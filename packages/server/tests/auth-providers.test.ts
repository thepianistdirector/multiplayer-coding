import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLiveGitHubOAuthProvider } from '../src/auth/providers.js';

type FetchHandler = (url: string) => Promise<Response> | Response;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch(handlers: Record<string, FetchHandler>): void {
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const handler = handlers[url];
    if (!handler) throw new Error(`Unexpected fetch: ${url}`);
    // API calls must carry the bearer token obtained from the exchange.
    if (url.startsWith('https://api.github.com/')) {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (headers.Authorization !== 'Bearer gho_token') {
        throw new Error(`Missing or wrong Authorization header for ${url}`);
      }
    }
    return handler(url);
  }));
}

const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const USER_URL = 'https://api.github.com/user';
const EMAILS_URL = 'https://api.github.com/user/emails';

const provider = () =>
  createLiveGitHubOAuthProvider({ clientId: 'client-id', clientSecret: 'client-secret' });

const exchange = () =>
  provider().exchangeCode({
    code: 'code-1',
    redirectUri: 'https://app.example/auth/github/callback',
    codeVerifier: 'verifier-1',
  });

describe('live GitHub OAuth provider email verification', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ignores the unverified profile email and uses the primary verified /user/emails entry', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ access_token: 'gho_token' }),
      [USER_URL]: () =>
        jsonResponse({ id: 42, login: 'octo', name: 'Octo Cat', email: 'spoofed@attacker.invalid' }),
      [EMAILS_URL]: () =>
        jsonResponse([
          { email: 'unverified@example.com', primary: false, verified: false },
          { email: 'secondary@example.com', primary: false, verified: true },
          { email: 'primary@example.com', primary: true, verified: true },
        ]),
    });
    const identity = await exchange();
    expect(identity.email).toBe('primary@example.com');
    expect(identity.providerUserId).toBe('42');
    expect(identity.login).toBe('octo');
  });

  it('falls back to any verified email when no primary is verified', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ access_token: 'gho_token' }),
      [USER_URL]: () => jsonResponse({ id: 42, login: 'octo' }),
      [EMAILS_URL]: () =>
        jsonResponse([
          { email: 'primary@example.com', primary: true, verified: false },
          { email: 'verified@example.com', primary: false, verified: true },
        ]),
    });
    expect((await exchange()).email).toBe('verified@example.com');
  });

  it('yields a null email when only unverified emails exist, even with a profile email', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ access_token: 'gho_token' }),
      [USER_URL]: () => jsonResponse({ id: 42, login: 'octo', email: 'profile@example.com' }),
      [EMAILS_URL]: () =>
        jsonResponse([{ email: 'unverified@example.com', primary: true, verified: false }]),
    });
    expect((await exchange()).email).toBeNull();
  });

  it('yields a null email when the /user/emails request fails', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ access_token: 'gho_token' }),
      [USER_URL]: () => jsonResponse({ id: 42, login: 'octo', email: 'profile@example.com' }),
      [EMAILS_URL]: () => jsonResponse({ message: 'nope' }, 403),
    });
    expect((await exchange()).email).toBeNull();
  });

  it('yields a null email when the /user/emails request throws', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ access_token: 'gho_token' }),
      [USER_URL]: () => jsonResponse({ id: 42, login: 'octo', email: 'profile@example.com' }),
      [EMAILS_URL]: () => {
        throw new Error('network down');
      },
    });
    expect((await exchange()).email).toBeNull();
  });

  it('collapses token-exchange failures to UNAUTHORIZED', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ error: 'bad_verification_code' }, 400),
    });
    await expect(exchange()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('collapses a missing access token to UNAUTHORIZED', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ error: 'incorrect_client_credentials' }),
    });
    await expect(exchange()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('collapses a malformed /user payload to UNAUTHORIZED', async () => {
    stubFetch({
      [TOKEN_URL]: () => jsonResponse({ access_token: 'gho_token' }),
      [USER_URL]: () => jsonResponse({ login: '' }),
    });
    await expect(exchange()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('refuses to construct without credentials', () => {
    expect(() => createLiveGitHubOAuthProvider({ clientId: '', clientSecret: 'x' })).toThrow();
    expect(() => createLiveGitHubOAuthProvider({ clientId: 'x', clientSecret: '' })).toThrow();
  });
});
