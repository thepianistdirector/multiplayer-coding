import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/api/mcp/config/route';
import { resolvePublicMcpConfig } from '../lib/mcp-public-config';
// The public download is plain ESM so users can run it directly with Node.
import { codexAddArguments, inspectCodexMcpGet } from '../public/downloads/tanduna-mcp-codex-login.mjs';

describe('public Tanduna MCP configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns only the public client values when Supabase auth is configured', () => {
    expect(resolvePublicMcpConfig('http://127.0.0.1:3100/api/mcp/config', {
      AUTH_MODE: 'supabase',
      NEXT_PUBLIC_APP_URL: 'https://tanduna.com/app',
      NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
      SUPABASE_SERVICE_ROLE_KEY: 'must-not-appear',
    })).toEqual({
      origin: 'https://tanduna.com',
      mcpUrl: 'https://tanduna.com/api/mcp',
      supabaseUrl: 'https://project.supabase.co',
      supabasePublishableKey: 'sb_publishable_example',
    });
  });

  it('is unavailable without Supabase auth, URL, or publishable key', () => {
    expect(resolvePublicMcpConfig('https://tanduna.com/api/mcp/config', {})).toBeNull();
    expect(resolvePublicMcpConfig('https://tanduna.com/api/mcp/config', {
      AUTH_MODE: 'supabase', NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    })).toBeNull();
  });

  it('rejects remote HTTP Supabase origins while retaining local HTTP development', () => {
    const base = {
      AUTH_MODE: 'supabase',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    };
    expect(resolvePublicMcpConfig('https://tanduna.com/api/mcp/config', {
      ...base,
      NEXT_PUBLIC_SUPABASE_URL: 'http://project.supabase.co',
    })).toBeNull();
    expect(resolvePublicMcpConfig('http://localhost:3100/api/mcp/config', {
      ...base,
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    })).toEqual({
      origin: 'http://localhost:3100',
      mcpUrl: 'http://localhost:3100/api/mcp',
      supabaseUrl: 'http://127.0.0.1:54321',
      supabasePublishableKey: 'sb_publishable_example',
    });
  });

  it('serves the exact public configuration and returns 503 when unavailable', async () => {
    vi.stubEnv('AUTH_MODE', 'supabase');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://tanduna.com');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'must-not-appear');

    const configured = await GET(new Request('http://127.0.0.1:3100/api/mcp/config'));
    expect(configured.status).toBe(200);
    expect(configured.headers.get('cache-control')).toBe('no-store');
    expect(await configured.json()).toEqual({
      origin: 'https://tanduna.com',
      mcpUrl: 'https://tanduna.com/api/mcp',
      supabaseUrl: 'https://project.supabase.co',
      supabasePublishableKey: 'sb_publishable_example',
    });

    vi.stubEnv('AUTH_MODE', 'local');
    const unavailable = await GET(new Request('https://tanduna.com/api/mcp/config'));
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('cache-control')).toBe('no-store');
    expect(await unavailable.json()).toEqual({
      error: {
        code: 'NOT_AVAILABLE',
        message: 'Tanduna MCP login is not configured.',
      },
    });
  });

  it('builds the exact documented Codex add command arguments', () => {
    expect(codexAddArguments('https://tanduna.com/api/mcp')).toEqual([
      'mcp', 'add', 'tanduna', '--url', 'https://tanduna.com/api/mcp',
      '--bearer-token-env-var', 'TANDUNA_ACCESS_TOKEN',
    ]);
  });

  it('reuses a matching named configuration and refuses a different endpoint', () => {
    expect(inspectCodexMcpGet({
      status: 0,
      stdout: JSON.stringify({
        enabled: true,
        transport: {
          type: 'streamable_http',
          url: 'https://tanduna.com/api/mcp',
          bearer_token_env_var: 'TANDUNA_ACCESS_TOKEN',
        },
      }),
      stderr: '',
    }, 'https://tanduna.com/api/mcp')).toEqual({ state: 'ready' });

    expect(inspectCodexMcpGet({
      status: 0,
      stdout: JSON.stringify({
        enabled: true,
        transport: {
          type: 'streamable_http',
          url: 'https://other.example/api/mcp',
          bearer_token_env_var: 'TANDUNA_ACCESS_TOKEN',
        },
      }),
      stderr: '',
    }, 'https://tanduna.com/api/mcp')).toMatchObject({ state: 'conflict' });
  });

  it('adds only when Codex explicitly reports the named configuration absent', () => {
    expect(inspectCodexMcpGet({
      status: 1, stdout: '', stderr: "No MCP server named 'tanduna' found.",
    }, 'https://tanduna.com/api/mcp')).toEqual({ state: 'absent' });

    expect(() => inspectCodexMcpGet({
      status: 1, stdout: '', stderr: 'configuration file is unreadable',
    }, 'https://tanduna.com/api/mcp')).toThrow('Could not inspect');
  });
});
