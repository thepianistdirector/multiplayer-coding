import { afterEach, describe, expect, it, vi } from 'vitest';
import { REAUTH_WINDOW_MS, REFRESH_TTL_MS, SESSION_TTL_MS } from '../src/auth/constants.js';
import { createTestApp } from './helpers/test-app.js';

afterEach(() => {
  vi.useRealTimers();
});

async function localUser(
  email = 'sess@local.test',
  username = 'sessuser',
) {
  const app = await createTestApp();
  const user = await app.createLocalUser({
    email,
    username,
    displayName: 'Sess',
    password: 'password123',
  });
  return { app, user };
}

describe('sessions', () => {
  it('returns a refresh token from signIn and lists the current session', async () => {
    const { app } = await localUser();
    const session = await app.signIn('sess@local.test', 'password123');
    expect(session.refreshToken).toBeTruthy();
    const listed = await app.listSessions(session.token);
    expect(listed.map((item) => item.id).sort()).toEqual(
      listed.filter((item) => item.current).map((item) => item.id).sort(),
    );
    expect(listed).toHaveLength(1);
    expect(listed[0]?.current).toBe(true);
  });

  it('requires reauth to revoke another session or all others, and allows sign-out', async () => {
    const { app } = await localUser();
    const first = await app.signIn('sess@local.test', 'password123');
    const second = await app.signIn('sess@local.test', 'password123');
    const listed = await app.listSessions(second.token);
    const other = listed.find((item) => !item.current);
    expect(other).toBeTruthy();
    await expect(app.revokeSession(second.token, other!.id)).rejects.toMatchObject({
      code: 'REAUTH_REQUIRED',
    });
    await expect(app.revokeOtherSessions(second.token)).rejects.toMatchObject({
      code: 'REAUTH_REQUIRED',
    });
    await app.reauthenticate(second.token, 'password123');
    await app.revokeSession(second.token, other!.id);
    expect(await app.sessionUser(first.token)).toBeNull();
    const third = await app.signIn('sess@local.test', 'password123');
    await app.reauthenticate(second.token, 'password123');
    const revoked = await app.revokeOtherSessions(second.token);
    expect(revoked.revoked).toBe(1);
    expect(await app.sessionUser(third.token)).toBeNull();
    await app.signOut(second.token);
    expect(await app.sessionUser(second.token)).toBeNull();
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const { app, user } = await localUser();
    const signedIn = await app.signIn('sess@local.test', 'password123');
    const rotated = await app.refreshSession(signedIn.refreshToken);
    expect(rotated.token).not.toBe(signedIn.token);
    expect(rotated.refreshToken).not.toBe(signedIn.refreshToken);
    expect(rotated.user.id).toBe(user.id);
    expect(await app.sessionUser(signedIn.token)).toBeNull();
    expect(await app.sessionUser(rotated.token)).toMatchObject({ id: user.id });
    await expect(app.refreshSession(signedIn.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    expect(await app.sessionUser(rotated.token)).toBeNull();
  });

  it('rejects an expired refresh token', async () => {
    const { app } = await localUser();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const signedIn = await app.signIn('sess@local.test', 'password123');
    vi.setSystemTime(new Date(Date.now() + REFRESH_TTL_MS + 1));
    await expect(app.refreshSession(signedIn.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('does not revive an expired session via a still-valid refresh token', async () => {
    const { app } = await localUser();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const signedIn = await app.signIn('sess@local.test', 'password123');
    vi.setSystemTime(new Date(Date.now() + SESSION_TTL_MS + 1));
    expect(await app.sessionUser(signedIn.token)).toBeNull();
    await expect(app.refreshSession(signedIn.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('expires the reauth window', async () => {
    const { app } = await localUser();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const signedIn = await app.signIn('sess@local.test', 'password123');
    await app.reauthenticate(signedIn.token, 'password123');
    await app.requireRecentReauth(signedIn.token);
    vi.setSystemTime(new Date(Date.now() + REAUTH_WINDOW_MS + 1));
    await expect(app.requireRecentReauth(signedIn.token)).rejects.toMatchObject({
      code: 'REAUTH_REQUIRED',
    });
  });
});
