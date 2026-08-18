import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAdapters } from '../src/app.js';
import { MAGIC_LINK_TTL_MS } from '../src/auth/constants.js';
import type { OutgoingEmail } from '../src/auth/providers.js';
import { createTestApp } from './helpers/test-app.js';

afterEach(() => {
  vi.useRealTimers();
});

function capturingAdapters() {
  const delivered: OutgoingEmail[] = [];
  const adapters = defaultAdapters();
  return {
    delivered,
    adapters: {
      ...adapters,
      auth: {
        ...adapters.auth,
        email: {
          mode: 'mock' as const,
          async deliver(email: OutgoingEmail) {
            delivered.push(email);
          },
        },
      },
    },
  };
}

function tokenFromBody(body: string): string {
  const match = /[?&]token=([^&\s]+)/.exec(body);
  if (!match?.[1]) throw new Error('magic-link token missing from email body');
  return match[1];
}

describe('magic link', () => {
  it('requests and completes a new-user sign-in from the captured email', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const unknown = await app.beginMagicLink({ email: 'New@Local.test', redirectTo: '/ok' });
    expect(unknown).toEqual({ requested: true });
    expect(delivered.map((item) => item.toAddress).sort()).toEqual(['new@local.test']);
    expect(delivered[0]?.body).toContain('/auth/magic-link/verify?token=');

    const completed = await app.completeMagicLink({ token: tokenFromBody(delivered[0]!.body) });
    expect(completed.isNewUser).toBe(true);
    expect(completed.redirectTo).toBe('/ok');
    expect(completed.user.email).toBe('new@local.test');
    expect(completed.user.usernameClaimedAt).toBeNull();
    expect(await app.sessionUser(completed.token)).toMatchObject({ id: completed.user.id });
  });

  it('signs a returning user into their existing account', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const existing = await app.createLocalUser({
      email: 'return@local.test',
      username: 'returner',
      displayName: 'Returner',
      password: 'password123',
    });
    await app.beginMagicLink({ email: 'Return@Local.test' });
    const completed = await app.completeMagicLink({ token: tokenFromBody(delivered[0]!.body) });
    expect(completed.isNewUser).toBe(false);
    expect(completed.user.id).toBe(existing.id);
    expect(completed.token).not.toBe('');
    expect(await app.sessionUser(completed.token)).toMatchObject({ id: existing.id });
  });

  it('returns the same requested shape for an unknown email', async () => {
    const app = await createTestApp();
    await expect(app.beginMagicLink({ email: 'nobody@local.test' })).resolves.toEqual({
      requested: true,
    });
  });

  it('rejects expired and replayed tokens with the same NOT_FOUND', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    await app.beginMagicLink({ email: 'expire@local.test' });
    const token = tokenFromBody(delivered[0]!.body);
    vi.setSystemTime(new Date(Date.now() + MAGIC_LINK_TTL_MS + 1));
    await expect(app.completeMagicLink({ token })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.useRealTimers();

    delivered.length = 0;
    await app.beginMagicLink({ email: 'once@local.test' });
    const once = tokenFromBody(delivered[0]!.body);
    await app.completeMagicLink({ token: once });
    await expect(app.completeMagicLink({ token: once })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('only mints a reauth token for the requesting session user and marks only that session', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'a@local.test',
      username: 'usera',
      displayName: 'A',
      password: 'password123',
    });
    await app.createLocalUser({
      email: 'b@local.test',
      username: 'userb',
      displayName: 'B',
      password: 'password123',
    });
    const sessionA = await app.signIn('a@local.test', 'password123');
    await expect(
      app.beginMagicLink({ email: 'a@local.test', reauthSessionToken: sessionA.token }),
    ).resolves.toEqual({ requested: true });
    expect(delivered.length).toBe(1);
    const token = tokenFromBody(delivered[0]!.body);
    const sessionB = await app.signIn('b@local.test', 'password123');
    await expect(
      app.beginMagicLink({ email: 'a@local.test', reauthSessionToken: sessionB.token }),
    ).resolves.toEqual({ requested: true });
    expect(delivered.length).toBe(1);
    const reauthed = await app.completeMagicLink({ token });
    expect(reauthed.token).toBe('');
    await app.requireRecentReauth(sessionA.token);
    await expect(app.requireRecentReauth(sessionB.token)).rejects.toMatchObject({
      code: 'REAUTH_REQUIRED',
    });
  });
});
