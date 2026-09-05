import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import {
  GITHUB_CALLBACK_URL,
  createGitHubPkceAuthorization,
  launchCodexWithAccessToken,
  loginWithGitHub,
  loginWithPassword,
  parseLauncherArguments,
} from '../public/downloads/tanduna-mcp-codex-login.mjs';

const config = {
  supabaseUrl: 'https://project.supabase.co',
  supabasePublishableKey: 'sb_publishable_fixture',
};

describe('ordinary GitHub MCP login helper', () => {
  it('requires explicit github mode and preserves arguments after the separator', () => {
    expect(parseLauncherArguments([])).toEqual({ github: false, help: false, codexArgs: [] });
    expect(parseLauncherArguments(['--github', '--', '--help', '--model', 'fixture'])).toEqual({
      github: true,
      help: false,
      codexArgs: ['--help', '--model', 'fixture'],
    });
    expect(parseLauncherArguments(['--', '--github']).github).toBe(false);
  });

  it('builds the official Supabase provider PKCE query with a fresh private verifier', () => {
    const flow = createGitHubPkceAuthorization(config.supabaseUrl);
    const url = new URL(flow.authorizationUrl);
    expect(url.origin + url.pathname).toBe('https://project.supabase.co/auth/v1/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      provider: 'github',
      redirect_to: 'http://127.0.0.1:43821/tanduna-mcp/callback',
      code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
      code_challenge_method: 's256',
    });
    expect(flow.verifier).toHaveLength(43);
    expect(flow.authorizationUrl).not.toContain(flow.verifier);
    expect(createGitHubPkceAuthorization(config.supabaseUrl).verifier).not.toBe(flow.verifier);
  });

  it('exchanges a real local callback using the exact PKCE body and returns only the access token', async () => {
    let authorizationUrl = '';
    let callbackResponse: Promise<Response> | undefined;
    const request = vi.fn<typeof fetch>(async (input, init) => {
      expect(input).toBe('https://project.supabase.co/auth/v1/token?grant_type=pkce');
      expect(init?.method).toBe('POST');
      expect(init?.headers).toEqual({
        apikey: config.supabasePublishableKey,
        'Content-Type': 'application/json',
      });
      const body = JSON.parse(String(init?.body));
      expect(Object.keys(body).sort()).toEqual(['auth_code', 'code_verifier']);
      expect(body.auth_code).toBe('local-code');
      expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(
        new URL(authorizationUrl).searchParams.get('code_challenge'),
      );
      return Response.json({
        access_token: 'access-fixture',
        refresh_token: 'discard-refresh',
        provider_token: 'discard-provider',
      });
    });
    const log = vi.fn();
    const access = await loginWithGitHub(config, {
      request,
      log,
      openBrowser: async (url: string) => {
        authorizationUrl = url;
        callbackResponse = fetch(`${GITHUB_CALLBACK_URL}?code=local-code`);
      },
    });
    expect(access).toBe('access-fixture');
    expect(await (await callbackResponse!).text()).toContain('GitHub sign-in finished');
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(
      /access-fixture|discard-refresh|discard-provider|local-code/,
    );
  });

  it('handles browser denial without a token request and permits a fresh retry', async () => {
    const request = vi.fn<typeof fetch>();
    let browserResponse: Promise<Response> | undefined;
    await expect(
      loginWithGitHub(config, {
        request,
        log: vi.fn(),
        openBrowser: async () => {
          browserResponse = fetch(
            `${GITHUB_CALLBACK_URL}?error=access_denied&error_description=do-not-print`,
          );
        },
      }),
    ).rejects.toThrow('cancelled or denied');
    expect(await (await browserResponse!).text()).not.toContain('do-not-print');
    expect(request).not.toHaveBeenCalled();
    const retry = new AbortController();
    await expect(
      loginWithGitHub(config, {
        request,
        log: vi.fn(),
        signal: retry.signal,
        openBrowser: async () => {
          retry.abort();
        },
      }),
    ).rejects.toThrow('cancelled');
  });

  it('rejects an unconfirmed exchange without exposing the provider response', async () => {
    let browserResponse: Promise<Response> | undefined;
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ error: 'do-not-print', access_token: 'must-not-pass' }, { status: 400 }),
      );
    await expect(
      loginWithGitHub(config, {
        request,
        log: vi.fn(),
        openBrowser: async () => {
          browserResponse = fetch(`${GITHUB_CALLBACK_URL}?code=expired-code`);
        },
      }),
    ).rejects.toThrow('GitHub sign-in was not confirmed');
    const browserText = await (await browserResponse!).text();
    expect(browserText).not.toMatch(/do-not-print|must-not-pass/);
  });

  it('cancels an in-flight exchange without returning a late session', async () => {
    const cancellation = new AbortController();
    let releaseResponse: (value: Response) => void = () => undefined;
    let browserResponse: Promise<unknown> | undefined;
    const request = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          releaseResponse = resolve;
          cancellation.abort();
        }),
    );
    const attempt = loginWithGitHub(config, {
      request,
      log: vi.fn(),
      signal: cancellation.signal,
      openBrowser: async () => {
        browserResponse = fetch(`${GITHUB_CALLBACK_URL}?code=pending-code`).catch(() => null);
      },
    });
    await expect(attempt).rejects.toThrow('cancelled');
    releaseResponse(Response.json({ access_token: 'late-access' }));
    await browserResponse;
    await expect(fetch(GITHUB_CALLBACK_URL)).rejects.toThrow();
  });

  it('times out with same-computer recovery instructions and closes the listener', async () => {
    const request = vi.fn<typeof fetch>();
    const log = vi.fn();
    await expect(
      loginWithGitHub(config, {
        request,
        log,
        timeoutMs: 30,
        openBrowser: async () => {
          throw new Error('No desktop browser');
        },
      }),
    ).rejects.toThrow('Use a browser on this computer and retry');
    expect(request).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).toContain('could not be opened automatically');
    await expect(fetch(GITHUB_CALLBACK_URL)).rejects.toThrow();
  });

  it('reports an occupied fixed port before opening a browser', async () => {
    const occupied = createServer();
    await new Promise<void>((resolve) => occupied.listen(43821, '127.0.0.1', resolve));
    const openBrowser = vi.fn();
    try {
      await expect(
        loginWithGitHub(config, { request: vi.fn(), log: vi.fn(), openBrowser }),
      ).rejects.toThrow('port 43821 is already in use');
      expect(openBrowser).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve, reject) =>
        occupied.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('preserves the default password token request', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ access_token: 'password-access', refresh_token: 'discard-refresh' }),
      );
    await expect(
      loginWithPassword(config, 'person@example.test', 'fixture-password', request),
    ).resolves.toBe('password-access');
    expect(request.mock.calls[0]?.[0]).toBe(
      'https://project.supabase.co/auth/v1/token?grant_type=password',
    );
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toEqual({
      email: 'person@example.test',
      password: 'fixture-password',
    });
  });

  it('passes the bearer only in the mocked child environment and preserves Codex arguments', async () => {
    const child = new EventEmitter();
    const environment = { PATH: '/fixture', TANDUNA_URL: 'https://fixture.test' };
    const spawnProcess = vi.fn(() => {
      queueMicrotask(() => child.emit('exit', 0, null));
      return child;
    });
    await expect(
      launchCodexWithAccessToken('access-fixture', ['--model', 'fixture'], {
        environment,
        spawnProcess,
      }),
    ).resolves.toEqual({ code: 0, signal: null });
    expect(spawnProcess).toHaveBeenCalledWith('codex', ['--model', 'fixture'], {
      stdio: 'inherit',
      env: { PATH: '/fixture', TANDUNA_ACCESS_TOKEN: 'access-fixture' },
    });
    expect(environment).toEqual({ PATH: '/fixture', TANDUNA_URL: 'https://fixture.test' });
  });
});
