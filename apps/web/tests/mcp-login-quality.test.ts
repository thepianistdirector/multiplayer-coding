import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { MultiplayerApp } from '@multiplayer/server';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { resolveSupabaseBearerActor } from '../lib/supabase-bearer-actor';
import {
  exactPublicConfig, fetchPublicConfig, trustedOrigin, verifyMcpConnection,
  passwordLoginFailure, inspectCodexCli, inspectCodexMcpGet, parseLauncherArguments,
  loginWithPassword,
} from '../public/downloads/tanduna-mcp-codex-login.mjs';

const config = { origin: 'https://tanduna.test', mcpUrl: 'https://tanduna.test/api/mcp', supabaseUrl: 'https://auth.test', supabasePublishableKey: 'sb_publishable_test' };

describe('MCP connection preparation and recovery', () => {
  it('accepts secure configured origins and loopback development only', () => {
    expect(exactPublicConfig(config, config.origin)).toEqual(config);
    expect(trustedOrigin('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000');
    for (const value of ['http://remote.test', 'https://user:pass@tanduna.test', 'https://tanduna.test/path', 'https://tanduna.test?token=x', 'file:///tmp/test']) expect(() => trustedOrigin(value)).toThrow();
    for (const patch of [{ origin: 'https://other.test', mcpUrl: 'https://other.test/api/mcp' }, { mcpUrl: config.mcpUrl + '?token=x' }, { supabaseUrl: 'http://remote.test' }, { supabaseUrl: 'https://auth.test/path' }]) expect(() => exactPublicConfig({ ...config, ...patch }, config.origin)).toThrow();
  });
  it('binds public discovery to the requested origin and refuses redirect transport', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_url: RequestInfo | URL, init?: RequestInit) => { expect(init?.redirect).toBe('error'); return Response.json(config); });
    expect(await fetchPublicConfig(config.origin, fetcher)).toEqual(config);
    await expect(fetchPublicConfig(config.origin, async () => Response.json({ ...config, origin: 'https://wrong.test', mcpUrl: 'https://wrong.test/api/mcp' }))).rejects.toThrow('inconsistent');
    await expect(fetchPublicConfig(config.origin, async () => { throw new Error('SECRET'); })).rejects.toThrow('Could not reach Tanduna');
  });
  it('checks actual handler initialization, all tool discovery and a real project read without saving', async () => {
    const app = new MultiplayerApp();
    const user = await app.createSeedUser({ id: 'check-owner', username: 'check_owner', email: 'check@fixture.invalid', displayName: 'Check', password: 'Fixture-only-12345' });
    const saveApp = vi.fn();
    const methods: string[] = [];
    const handler = createTandunaMcpHandlers({ getApp: async () => app, resolveActor: async request => request.headers.get('Authorization') === 'Bearer synthetic-access' ? user : null, saveApp });
    const request: typeof fetch = async (url, init) => { expect(init?.redirect).toBe('error'); methods.push(JSON.parse(String(init?.body)).method); return handler.POST(new Request(url, init)); };
    expect(await verifyMcpConnection(config, 'synthetic-access', request)).toEqual({ toolCount: 55 });
    expect(methods).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
    expect(saveApp).not.toHaveBeenCalled();
    await expect(verifyMcpConnection(config, 'rejected-access', request)).rejects.toThrow('did not accept this session');
  });
  it.each([401, 403, 409, 429, 503])('does not launch or echo response details after HTTP %s', async status => {
    await expect(verifyMcpConnection(config, 'SECRET', async () => new Response('SECRET response detail', { status }))).rejects.not.toThrow('SECRET');
  });
  it.each(['wrong-id', 'error', 'bad-protocol', 'missing-tools', 'read-failure'])('rejects an unconfirmed %s endpoint response', async mode => {
    const fetcher: typeof fetch = async (_url, init) => {
      const p = JSON.parse(String(init?.body));
      if (p.method === 'notifications/initialized') return new Response(null, { status: 202 });
      let result: object = { protocolVersion: mode === 'bad-protocol' ? 'wrong' : '2025-11-25', serverInfo: { name: 'tanduna' }, capabilities: { tools: {} } };
      if (p.method === 'tools/list') result = { tools: mode === 'missing-tools' ? [] : [{ name: 'tanduna.projects.search', annotations: { readOnlyHint: true }, inputSchema: {} }] };
      if (p.method === 'tools/call') result = { isError: mode === 'read-failure', structuredContent: { projects: [] } };
      return Response.json({ jsonrpc: '2.0', id: mode === 'wrong-id' ? 999 : p.id, ...(mode === 'error' ? { error: { message: 'SECRET' } } : { result }) });
    };
    await expect(verifyMcpConnection(config, 'synthetic', fetcher)).rejects.toThrow();
  });
  it('supports a login check without altering the legacy option shape', () => {
    expect(parseLauncherArguments(['--check', '--github'])).toMatchObject({ check: true, github: true });
    expect(parseLauncherArguments(['--', '--check'])).not.toHaveProperty('check');
  });
  it('offers bounded recovery instructions and never echoes arbitrary provider codes', async () => {
    expect(passwordLoginFailure(400, 'email_not_confirmed')).toContain('Confirm your Tanduna email');
    expect(passwordLoginFailure(400, 'invalid_credentials')).toContain('reset your password');
    expect(passwordLoginFailure(429, 'anything')).toContain('Wait');
    expect(passwordLoginFailure(400, 'SECRET')).not.toContain('SECRET');
    await expect(loginWithPassword(config, 'email', 'SECRET', async (_url: RequestInfo | URL, init?: RequestInit) => { expect(init?.redirect).toBe('error'); throw new Error('SECRET'); })).rejects.not.toThrow('SECRET');
  });
  it('detects missing or old Codex before collecting credentials and bounds all commands', () => {
    expect(() => inspectCodexCli(config.mcpUrl, () => ({ error: { code: 'ENOENT' } }))).toThrow('not found on PATH');
    expect(() => inspectCodexCli(config.mcpUrl, () => ({ status: 0, stdout: 'old' }))).toThrow('Update Codex');
    const run = vi.fn((_command: string, args: string[], options: { timeout: number }) => { expect(options.timeout).toBe(15000); return args.includes('--help') ? { status: 0, stdout: '--bearer-token-env-var' } : { status: 1, stderr: 'No MCP server named tanduna found' }; });
    expect(inspectCodexCli(config.mcpUrl, run)).toEqual({ state: 'absent' });
    expect(run).toHaveBeenCalledTimes(2);
  });
  it('preserves user tool restrictions with an explicit warning and rejects competing auth headers', () => {
    const base = { url: config.mcpUrl, bearer_token_env_var: 'TANDUNA_ACCESS_TOKEN' };
    const inspect = (value: object) => inspectCodexMcpGet({ status: 0, stdout: JSON.stringify(value) }, config.mcpUrl);
    expect(inspect({ ...base, disabled_tools: ['tanduna.tasks.create'] })).toMatchObject({ state: 'ready', warning: expect.stringContaining('restrictions stay') });
    for (const headers of [{ http_headers: { Authorization: 'SECRET' } }, { env_http_headers: { authorization: 'OTHER' } }, { transport: { ...base, http_headers_helper: 'anything' } }]) expect(inspect({ ...base, ...headers })).toMatchObject({ state: 'conflict' });
  });
});

describe('actual bearer verification failure classes', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it.each(['invalid', 'network', 'provider', 'conflict', 'confirmed'])('distinguishes %s without provider details or cookie fallback', async mode => {
    vi.stubEnv('AUTH_MODE', 'supabase'); vi.stubEnv('NEXT_PUBLIC_APP_URL', config.origin); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', config.supabaseUrl); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', config.supabasePublishableKey);
    const app = new MultiplayerApp();
    const realResolve = app.resolveSupabaseActor.bind(app);
    const resolver = vi.spyOn(app, 'resolveSupabaseActor').mockImplementation(async identity => { if (mode === 'conflict') throw new DomainError('CONFLICT', 'SECRET email/account info'); return realResolve(identity); });
    const provider = vi.fn<typeof fetch>(async (_url, init) => {
      expect(init?.redirect).toBe('error'); expect(init?.signal).toBeInstanceOf(AbortSignal);
      if (mode === 'network') throw new Error('SECRET network');
      if (mode === 'invalid' || mode === 'provider') return Response.json({ message: 'SECRET provider detail' }, { status: mode === 'invalid' ? 401 : 503 });
      return Response.json({ id: '97a7d5df-c5a0-4bb8-8cc4-8c46227f8753', email: 'fixture@quality.invalid', email_confirmed_at: '2026-09-05T12:00:00Z' });
    });
    vi.stubGlobal('fetch', provider);
    const handler = createTandunaMcpHandlers({ getApp: async () => app, resolveActor: resolveSupabaseBearerActor, saveApp: vi.fn() });
    const call = (authorization: string | null) => handler.POST(new Request(config.mcpUrl, { method: 'POST', headers: { ...(authorization ? { authorization } : {}), cookie: 'session=ignored' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }));
    const missing = await call(null); expect(missing.status).toBe(401); expect(provider).not.toHaveBeenCalled();
    const result = await call('Bearer synthetic');
    expect(result.status).toBe(({ invalid: 401, network: 503, provider: 503, conflict: 409, confirmed: 200 } as Record<string, number>)[mode]);
    expect(await result.text()).not.toContain('SECRET');
    if (!['confirmed', 'conflict'].includes(mode)) expect(resolver).not.toHaveBeenCalled();
    expect(app.db.sessions).toHaveLength(0);
  });
});
