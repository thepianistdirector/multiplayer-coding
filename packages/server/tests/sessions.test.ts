import { afterEach, describe, expect, it, vi } from 'vitest';
import { REAUTH_WINDOW_MS, REFRESH_REUSE_GRACE_MS, REFRESH_TTL_MS, SESSION_TTL_MS } from '../src/auth/constants.js';
import { hashToken } from '../src/auth/tokens.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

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
    expect(session.refreshToken).not.toBe(session.token);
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
    // Reuse inside the grace window is a duplicate request, not a replay: it is
    // denied, but it must not destroy the session the winner just rotated into.
    // Revoking on this case signed users out whenever two tabs refreshed at once.
    await expect(app.refreshSession(signedIn.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    expect(await app.sessionUser(rotated.token)).toMatchObject({ id: user.id });

    // Past the grace window the same presentation is a genuine replay of a
    // consumed token, so the whole family dies.
    let replayToken = signedIn.refreshToken;
    if (process.env.TEST_PG === '1') {
      // consumed_at is intentionally monotonic, so an already-consumed row cannot
      // be aged in place. Insert a historical presentation on the same live family.
      replayToken = 'rfr_historical_replay';
      await ownerTestPool()!.query(
        `INSERT INTO refresh_tokens(
           id, session_id, token_hash, created_at, expires_at, consumed_at
         ) SELECT
           'rft_historical_replay', s.id, $1, v.now_ms - $2, v.now_ms + 60000, v.now_ms - $2
         FROM sessions s
         CROSS JOIN LATERAL (
           SELECT (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint AS now_ms
         ) v
         WHERE s.token = $3`,
        [
          hashToken(replayToken),
          REFRESH_REUSE_GRACE_MS + 1_000,
          hashToken(rotated.token),
        ],
      );
    } else {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(Date.now() + REFRESH_REUSE_GRACE_MS + 1_000));
    }
    await expect(app.refreshSession(replayToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    vi.useRealTimers();
    expect(await app.sessionUser(rotated.token)).toBeNull();
  });

  it('does not sign the winner out when two refreshes race', async () => {
    const { app, user } = await localUser();
    const signedIn = await app.signIn('sess@local.test', 'password123');
    const results = await Promise.allSettled([
      app.refreshSession(signedIn.refreshToken),
      app.refreshSession(signedIn.refreshToken),
    ]);
    const won = results.filter((result) => result.status === 'fulfilled');
    expect(won).toHaveLength(1);
    // The surviving token must actually work: the point of the grace window is
    // that a lost race costs the loser its request, not the user their session.
    const winner = (won[0] as PromiseFulfilledResult<{ token: string }>).value;
    expect(await app.sessionUser(winner.token)).toMatchObject({ id: user.id });
  });

  it('rejects a refresh once both the session and its refresh window are gone', async () => {
    const { app } = await localUser();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const signedIn = await app.signIn('sess@local.test', 'password123');
    // Retitled, because moving the clock past the refresh TTL also moves it past the
    // session TTL — the refresh window is four times longer — so this cannot tell which
    // of the two expiries refused the request, as a reviewer pointed out. The refusal is
    // still worth pinning at the contract level; the refresh expiry ON ITS OWN is
    // observable only by ageing that row, which needs the database (see
    // tests/pg/sessions.pg.test.ts).
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE sessions SET expires_at = 0');
      await ownerTestPool()!.query('UPDATE refresh_tokens SET expires_at = 0');
    } else {
      vi.setSystemTime(new Date(Date.now() + REFRESH_TTL_MS + 1));
    }
    await expect(app.refreshSession(signedIn.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('does not revive an expired session via a still-valid refresh token', async () => {
    const { app } = await localUser();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const signedIn = await app.signIn('sess@local.test', 'password123');
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE sessions SET expires_at = 0');
    } else {
      vi.setSystemTime(new Date(Date.now() + SESSION_TTL_MS + 1));
    }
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
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE sessions SET reauthenticated_at = 0');
    } else {
      vi.setSystemTime(new Date(Date.now() + REAUTH_WINDOW_MS + 1));
    }
    await expect(app.requireRecentReauth(signedIn.token)).rejects.toMatchObject({
      code: 'REAUTH_REQUIRED',
    });
  });

  it('allows revokeSession of the current session without reauth', async () => {
    const { app } = await localUser();
    const session = await app.signIn('sess@local.test', 'password123');
    const listed = await app.listSessions(session.token);
    expect(listed[0]?.id).toBeTruthy();
    await app.revokeSession(session.token, listed[0]!.id);
    expect(await app.sessionUser(session.token)).toBeNull();
  });

  it('collapses unknown refresh tokens to UNAUTHORIZED', async () => {
    const { app } = await localUser();
    await expect(app.refreshSession('rfr_unknown')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Unauthorized',
    });
  });

  it('rejects reauthenticate with the wrong password and leaves the window closed', async () => {
    const { app } = await localUser();
    const session = await app.signIn('sess@local.test', 'password123');
    await expect(app.reauthenticate(session.token, 'wrong-password')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Invalid credentials',
    });
    await expect(app.requireRecentReauth(session.token)).rejects.toMatchObject({
      code: 'REAUTH_REQUIRED',
    });
  });
});
