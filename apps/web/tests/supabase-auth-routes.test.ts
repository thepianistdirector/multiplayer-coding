import { afterEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, type SupabaseAuthClient, type SupabaseVerifiedIdentity } from '@multiplayer/server';
import { DomainError } from '@multiplayer/domain';
import {
  handleSupabaseCallback,
  handleSupabaseRecovery,
  handleSupabaseSignUp,
  supabaseGitHubAuthorizeResponse,
} from '../lib/supabase-auth-handlers';
import { resolveSupabaseBearerActor } from '../lib/supabase-bearer-actor';
import { AUTH_REQUEST_BODY_BYTES } from '../lib/request-body';

const identity: SupabaseVerifiedIdentity = {
  subject: '97a7d5df-c5a0-4bb8-8cc4-8c46227f8753',
  email: 'builder@example.com',
  displayName: 'Example Builder',
  source: 'github',
  verifiedAt: Date.parse('2026-09-05T12:00:00.000Z'),
};

const env = {
  AUTH_MODE: 'supabase',
  NEXT_PUBLIC_APP_URL: 'https://app.example',
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
};

function request(path: string, body: Record<string, string>): Request {
  return new Request(`https://app.example${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://app.example' },
    body: JSON.stringify(body),
  });
}

function fakeClient(overrides: Partial<SupabaseAuthClient> = {}): SupabaseAuthClient {
  return {
    signUp: vi.fn(async () => ({ confirmationRequired: true, session: null })),
    signInWithPassword: vi.fn(async () => ({ accessToken: 'access', refreshToken: 'refresh', identity })),
    requestPasswordRecovery: vi.fn(async () => undefined),
    updatePassword: vi.fn(async () => undefined),
    verifyAccessToken: vi.fn(async () => identity),
    githubAuthorizeUrl: vi.fn(() =>
      'https://project.supabase.co/auth/v1/authorize?provider=github&redirect_to=https%3A%2F%2Fapp.example%2Fauth%2Fcallback',
    ),
    ...overrides,
  };
}

describe('Supabase ordinary auth route handlers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.AUTH_MODE;
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  });

  it('keeps sign-up pending until Supabase confirms the email', async () => {
    const app = new MultiplayerApp();
    const response = await handleSupabaseSignUp(
      request('/api/v1/auth/sign-up', { email: identity.email, password: 'password123' }),
      app,
      async () => undefined,
      { client: fakeClient(), env },
    );

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ status: 'confirmation_required' });
    expect(app.db.users).toHaveLength(0);
  });

  it('rejects an oversized auth body before calling Supabase', async () => {
    const client = fakeClient();
    const oversized = new Request('https://app.example/api/v1/auth/sign-up', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': '1',
        origin: 'https://app.example',
      },
      body: new Uint8Array(AUTH_REQUEST_BODY_BYTES + 1),
    });
    const response = await handleSupabaseSignUp(
      oversized,
      new MultiplayerApp(),
      async () => undefined,
      { client, env },
    );
    expect(response.status).toBe(413);
    expect(client.signUp).not.toHaveBeenCalled();
  });

  it('bridges only the identity returned by token verification and sets the app session', async () => {
    const app = new MultiplayerApp();
    const client = fakeClient();
    const response = await handleSupabaseCallback(
      request('/api/v1/auth/callback', { accessToken: 'provider-access-token', email: 'ignored@invalid', confirmAccount: 'true' }),
      app,
      async () => undefined,
      { client, env },
    );

    expect(client.verifyAccessToken).toHaveBeenCalledWith('provider-access-token');
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('mp_session=');
    await expect(response.json()).resolves.toMatchObject({
      status: 'signed_in',
      user: { email: identity.email, usernameClaimedAt: null },
      redirectTo: '/auth/onboarding',
    });
  });

  it.each([undefined, 'false', '1'])('previews an unsolicited token without creating or replacing a session (%s)', async (confirmation) => {
    const app = new MultiplayerApp();
    const existing = await app.completeSupabaseSignIn({ identity: { ...identity, subject: '840979d0-00f5-4f34-bfc9-83d820a382de', email: 'victim@example.com' } });
    const before = structuredClone(app.db);
    const persist = vi.fn();
    const response = await handleSupabaseCallback(
      request('/api/v1/auth/callback', { accessToken: 'attacker-owned-valid-token', ...(confirmation ? { confirmAccount: confirmation } : {}) }),
      app, persist, { client: fakeClient(), env },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'account_confirmation_required', email: identity.email });
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(app.db).toEqual(before);
    expect(persist).not.toHaveBeenCalled();
    expect((await app.sessionUser(existing.token))?.email).toBe('victim@example.com');
  });

  it('uses one public recovery result and the configured callback', async () => {
    const client = fakeClient();
    const response = await handleSupabaseRecovery(
      request('/api/v1/auth/recover', { email: identity.email }),
      { client, env },
    );
    expect(response.status).toBe(202);
    expect(client.requestPasswordRecovery).toHaveBeenCalledWith(
      identity.email,
      'https://app.example/auth/callback',
    );
    await expect(response.json()).resolves.toEqual({ status: 'recovery_requested' });
  });

  it('completes password recovery before bridging the verified provider identity', async () => {
    const app = new MultiplayerApp();
    const old = await app.completeSupabaseSignIn({ identity });
    const client = fakeClient();
    const response = await handleSupabaseCallback(
      request('/api/v1/auth/callback', {
        accessToken: 'recovery-access-token',
        newPassword: 'replacement-password',
      }),
      app,
      async () => undefined,
      { client, env },
    );
    expect(client.updatePassword).toHaveBeenCalledWith(
      'recovery-access-token',
      'replacement-password',
    );
    expect(client.verifyAccessToken).toHaveBeenCalledWith('recovery-access-token');
    expect(response.status).toBe(200);
    await expect(app.sessionUser(old.token)).resolves.toBeNull();
    await expect(app.refreshSession(old.refreshToken)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it.each(['update', 'verify'])('preserves local sessions when provider %s fails during recovery', async (stage) => {
    const app = new MultiplayerApp();
    const old = await app.completeSupabaseSignIn({ identity });
    const fail = async () => { throw new DomainError('UNAUTHORIZED', 'Rejected provider token'); };
    const client = fakeClient(stage === 'update' ? { updatePassword: fail } : { verifyAccessToken: fail });
    const persist = vi.fn();
    const response = await handleSupabaseCallback(
      request('/api/v1/auth/callback', { accessToken: 'recovery-token', newPassword: 'replacement-password' }),
      app, persist, { client, env },
    );
    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(persist).not.toHaveBeenCalled();
    await expect(app.sessionUser(old.token)).resolves.toMatchObject({ id: old.user.id });
  });

  it('redirects GitHub sign-in through Supabase and maps a bearer token without cookies', async () => {
    const app = new MultiplayerApp();
    const redirect = supabaseGitHubAuthorizeResponse({ client: fakeClient(), env });
    expect(redirect.status).toBe(303);
    expect(redirect.headers.get('location')).toContain('/auth/v1/authorize?provider=github');

    Object.assign(process.env, env);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: unknown, init?: RequestInit) => {
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer mcp-access-token');
        return new Response(
          JSON.stringify({
            id: identity.subject,
            email: identity.email,
            email_confirmed_at: '2026-09-05T12:00:00.000Z',
            app_metadata: { provider: 'github' },
            user_metadata: { full_name: identity.displayName },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );
    const actor = await resolveSupabaseBearerActor(
      new Request('https://app.example/mcp', { headers: { authorization: 'Bearer mcp-access-token' } }),
      app,
    );
    expect(actor).toMatchObject({ email: identity.email });
    expect(app.db.sessions).toHaveLength(0);
  });
});
