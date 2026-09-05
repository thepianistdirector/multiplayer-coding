import { describe, expect, it, vi } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { createSupabaseAuthClient, supabaseAppUserId } from '../src/auth/supabase-provider.js';

const SUBJECT = '97a7d5df-c5a0-4bb8-8cc4-8c46227f8753';

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function verifiedUser() {
  return {
    id: SUBJECT,
    email: 'builder@example.com',
    email_confirmed_at: '2026-09-05T12:00:00.000Z',
    app_metadata: { provider: 'github' },
    user_metadata: { full_name: 'Example Builder' },
  };
}

describe('ordinary Supabase authentication', () => {
  it('verifies the provider token before creating one stable app actor and app session', async () => {
    const calls: string[] = [];
    const request = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/token?grant_type=password')) {
        return response({ access_token: 'access-1', refresh_token: 'refresh-1' });
      }
      if (url.endsWith('/user')) return response(verifiedUser());
      throw new Error(`Unexpected URL ${url}`);
    });
    const provider = createSupabaseAuthClient({
      url: 'https://project.supabase.co',
      publishableKey: 'publishable-key',
      fetch: request as typeof fetch,
    });
    const app = new MultiplayerApp();

    const upstream = await provider.signInWithPassword('builder@example.com', 'password123');
    const first = await app.completeSupabaseSignIn({ identity: upstream.identity });
    const second = await app.completeSupabaseSignIn({ identity: upstream.identity });

    expect(calls).toEqual([
      'https://project.supabase.co/auth/v1/token?grant_type=password',
      'https://project.supabase.co/auth/v1/user',
    ]);
    expect(first.user).toMatchObject({
      id: supabaseAppUserId(SUBJECT),
      email: 'builder@example.com',
      usernameClaimedAt: null,
    });
    expect(first.user.emailVerifiedAt).toBe(Date.parse('2026-09-05T12:00:00.000Z'));
    expect(first.isNewUser).toBe(true);
    expect(first.redirectTo).toBe('/auth/onboarding');
    expect(second.user.id).toBe(first.user.id);
    expect(second.isNewUser).toBe(false);
    await expect(app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
    expect(app.db.users).toHaveLength(1);
  });

  it('returns confirmation-required without creating a local actor', async () => {
    const request = vi.fn(async () => response(verifiedUser()));
    const provider = createSupabaseAuthClient({
      url: 'https://project.supabase.co',
      publishableKey: 'publishable-key',
      fetch: request as typeof fetch,
    });

    await expect(
      provider.signUp({
        email: 'builder@example.com',
        password: 'password123',
        redirectTo: 'https://app.example/auth/callback',
      }),
    ).resolves.toEqual({ confirmationRequired: true, session: null });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('requests recovery using the configured callback and rejects an unconfirmed token', async () => {
    const request = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/recover?')) return response({});
      if (url.endsWith('/user') && request.mock.calls.length === 2) return response(verifiedUser());
      if (url.endsWith('/user')) {
        return response({ ...verifiedUser(), email_confirmed_at: null, confirmed_at: null });
      }
      throw new Error(`Unexpected URL ${url}`);
    });
    const provider = createSupabaseAuthClient({
      url: 'https://project.supabase.co',
      publishableKey: 'publishable-key',
      fetch: request as typeof fetch,
    });

    await expect(
      provider.requestPasswordRecovery('builder@example.com', 'https://app.example/auth/callback'),
    ).resolves.toBeUndefined();
    expect(String(request.mock.calls[0]?.[0])).toContain(
      'redirect_to=https%3A%2F%2Fapp.example%2Fauth%2Fcallback',
    );
    await expect(provider.updatePassword('recovery-token', 'replacement-password')).resolves.toBeUndefined();
    await expect(provider.verifyAccessToken('unconfirmed-token')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });
});
