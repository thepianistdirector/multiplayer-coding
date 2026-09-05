import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashToken } from '../../src/auth/tokens.js';
import { issueSessionTx } from '../../src/pg/sessions.js';
import { withActor, withService } from '../../src/pg/client.js';
import { insertUser, openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

describe.skipIf(!PG_ENABLED)('sessions pg', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('stores SHA-256 hashes and never persists the raw session or refresh token', async () => {
    await insertUser(harness.owner, {
      id: 'usr_sess',
      email: 'sess@local.test',
      username: 'sessuser',
      password: 'password123',
    });
    const signedIn = await harness.app.signIn('sess@local.test', 'password123');
    expect(signedIn.token.startsWith('tok_')).toBe(true);
    expect(signedIn.refreshToken.startsWith('rfr_')).toBe(true);
    expect(signedIn.refreshToken).not.toBe(signedIn.token);

    const stored = await harness.owner.query<{ token: string; id: string }>(
      'SELECT id, token FROM sessions WHERE user_id = $1',
      ['usr_sess'],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]?.token).toBe(hashToken(signedIn.token));
    expect(stored.rows[0]?.token).not.toBe(signedIn.token);
    expect(stored.rows[0]?.id).not.toBe(signedIn.token);

    const refresh = await harness.owner.query<{ token_hash: string }>(
      'SELECT token_hash FROM refresh_tokens WHERE session_id = $1',
      [stored.rows[0]?.id],
    );
    expect(refresh.rows.map((row) => row.token_hash).sort()).toEqual(
      [hashToken(signedIn.refreshToken)].sort(),
    );
    const leaked = await harness.owner.query(
      `SELECT 1 FROM sessions WHERE token = $1
       UNION ALL
       SELECT 1 FROM refresh_tokens WHERE token_hash = $1 OR token_hash = $2`,
      [signedIn.token, signedIn.refreshToken],
    );
    expect(leaked.rows).toHaveLength(0);
  });

  it('returns the exact durable session timestamps when the caller clock is hostile', async () => {
    await insertUser(harness.owner, {
      id: 'usr_clock',
      email: 'clock@local.test',
      username: 'clockuser',
    });
    const decision = await harness.owner.query<{ at: string }>(
      "SELECT (date_part('epoch', clock_timestamp()) * 1000)::bigint::text AS at",
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2000-01-01T00:00:00.000Z'));
    try {
      const issued = await withService(harness.app.servicePool, 'usr_clock', (tx) =>
        issueSessionTx(tx, 'usr_clock', undefined, Number(decision.rows[0]?.at)),
      );
      const stored = await harness.owner.query<{
        created_at: string;
        expires_at: string;
        revoked_at: string | null;
        last_used_at: string | null;
        reauthenticated_at: string | null;
      }>(
        `SELECT created_at,expires_at,revoked_at,last_used_at,reauthenticated_at
           FROM sessions WHERE id=$1`,
        [issued.session.id],
      );
      expect(issued.session.createdAt).toBe(Number(stored.rows[0]?.created_at));
      expect(issued.session.expiresAt).toBe(Number(stored.rows[0]?.expires_at));
      expect(issued.session.revokedAt).toBe(stored.rows[0]?.revoked_at);
      expect(issued.session.lastUsedAt).toBe(stored.rows[0]?.last_used_at);
      expect(issued.session.reauthenticatedAt).toBe(stored.rows[0]?.reauthenticated_at);
      expect(issued.session.createdAt).not.toBe(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails closed on legacy raw-token session rows', async () => {
    await insertUser(harness.owner, {
      id: 'usr_legacy',
      email: 'legacy@local.test',
      username: 'legacyuser',
    });
    const now = Date.now();
    await harness.owner.query(
      `INSERT INTO sessions (id, user_id, token, created_at, expires_at)
       VALUES ('sess_legacy', 'usr_legacy', 'sess_legacy_raw', $1, $2)`,
      [now, now + 7 * 24 * 3600_000],
    );
    expect(await harness.app.sessionUser('sess_legacy_raw')).toBeNull();
    const hashedLookup = await withActor(harness.app.pool, null, (tx) =>
      tx.query('SELECT id FROM lookup_session_user($1, $2)', ['sess_legacy_raw', now + 1]),
    );
    expect(hashedLookup.rows).toHaveLength(0);
  });

  it('refuses an expired refresh token while its session is still live', async () => {
    await insertUser(harness.owner, {
      id: 'usr_rt',
      email: 'rt@local.test',
      username: 'rtuser',
      password: 'password123',
    });
    const signedIn = await harness.app.signIn('rt@local.test', 'password123');
    // A second, already-expired refresh row on the same live session — rather than ageing
    // the live one, which 0021 made impossible on purpose: the guard trigger holds
    // expires_at immutable on UPDATE, so my first attempt at this pin reported rowCount 1
    // and changed nothing, and the flow correctly rotated a token that was still valid.
    // The contract-level pin cannot isolate this at all: moving the clock past the refresh
    // window (30 days) also passes the session window (7 days), so the refusal there could
    // be either expiry. This is the arrangement that separates them.
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO refresh_tokens (id, session_id, token_hash, created_at, expires_at)
       VALUES ('rft_expired', (SELECT id FROM sessions WHERE token = $1), $2, $3, $4)`,
      [hashToken(signedIn.token), hashToken('rfr_expired_probe'), at - 10_000, at - 1],
    );
    expect((await harness.app.sessionUser(signedIn.token))?.id).toBe('usr_rt');
    await expect(harness.app.refreshSession('rfr_expired_probe')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    // An expired presentation is not a replay, so the live session it belongs to survives:
    // the user keeps working until the session itself expires.
    expect((await harness.app.sessionUser(signedIn.token))?.id).toBe('usr_rt');
  });

  it('hides refresh_tokens and sessions across users and denies foreign writes', async () => {
    await insertUser(harness.owner, {
      id: 'usr_owner',
      email: 'owner@local.test',
      username: 'owneruser',
      password: 'password123',
    });
    await insertUser(harness.owner, {
      id: 'usr_out',
      email: 'out@local.test',
      username: 'outsider',
      password: 'password123',
    });
    const ownerSession = await harness.app.signIn('owner@local.test', 'password123');
    const outsiderSession = await harness.app.signIn('out@local.test', 'password123');
    const ownerRow = await harness.owner.query<{ id: string }>(
      'SELECT id FROM sessions WHERE token = $1',
      [hashToken(ownerSession.token)],
    );
    const ownerSessionId = ownerRow.rows[0]?.id;
    expect(ownerSessionId).toBeTruthy();
    const ownerRefresh = await harness.owner.query<{ id: string }>(
      'SELECT id FROM refresh_tokens WHERE session_id = $1',
      [ownerSessionId],
    );
    expect(ownerRefresh.rows.map((row) => row.id).sort()).toHaveLength(1);

    const outsiderSeesSessions = await withActor(harness.app.pool, 'usr_out', (tx) =>
      tx.query<{ id: string }>('SELECT id FROM sessions ORDER BY id'),
    );
    expect(outsiderSeesSessions.rows.map((row) => row.id).sort()).toEqual(
      (
        await harness.owner.query<{ id: string }>(
          'SELECT id FROM sessions WHERE user_id = $1 ORDER BY id',
          ['usr_out'],
        )
      ).rows
        .map((row) => row.id)
        .sort(),
    );
    expect(outsiderSeesSessions.rows.map((row) => row.id)).not.toContain(ownerSessionId);

    const outsiderSeesRefresh = await withActor(harness.app.pool, 'usr_out', (tx) =>
      tx.query<{ id: string }>('SELECT id FROM refresh_tokens ORDER BY id'),
    );
    expect(outsiderSeesRefresh.rows.map((row) => row.id)).not.toContain(ownerRefresh.rows[0]?.id);
    expect(outsiderSeesRefresh.rows.map((row) => row.id).sort()).toEqual(
      (
        await harness.owner.query<{ id: string }>(
          `SELECT rt.id FROM refresh_tokens rt
           JOIN sessions s ON s.id = rt.session_id
           WHERE s.user_id = $1
           ORDER BY rt.id`,
          ['usr_out'],
        )
      ).rows
        .map((row) => row.id)
        .sort(),
    );

    const anonSessions = await withActor(harness.app.pool, null, (tx) =>
      tx.query('SELECT id FROM sessions'),
    );
    expect(anonSessions.rows).toHaveLength(0);
    const anonRefresh = await withActor(harness.app.pool, null, (tx) =>
      tx.query('SELECT id FROM refresh_tokens'),
    );
    expect(anonRefresh.rows).toHaveLength(0);

    await expect(
      withActor(harness.app.pool, 'usr_out', (tx) =>
        tx.query('UPDATE sessions SET revoked_at = $1 WHERE id = $2', [Date.now(), ownerSessionId]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await harness.app.sessionUser(ownerSession.token)).toMatchObject({ id: 'usr_owner' });

    // Direct session INSERT is now refused by the grant layer before RLS is even
    // consulted (0015 revoked INSERT/DELETE from app_user, because either one let
    // an actor place its own pre-stamped row and skip the reauth gate).
    //
    // The privilege is asserted separately because this INSERT targets a *foreign*
    // user, which RLS refuses on its own: restoring the grant leaves the refusal
    // intact and the pin green, while own-row inserts become possible again.
    const sessionInsert = await harness.owner.query<{ ok: boolean }>(
      "SELECT has_table_privilege('app_user', 'sessions', 'INSERT') AS ok",
    );
    expect(sessionInsert.rows[0]?.ok).toBe(false);
    const issueGrants = await harness.owner.query<{ app_user: boolean; app_service: boolean }>(
      `SELECT
         has_function_privilege(
           'app_user',
           'issue_session(text,text,text,bigint,bigint,text,text,bigint,text,text,bigint)',
           'EXECUTE'
         ) AS app_user,
         has_function_privilege(
           'app_service',
           'issue_session(text,text,text,bigint,bigint,text,text,bigint,text,text,bigint)',
           'EXECUTE'
         ) AS app_service`,
    );
    expect(issueGrants.rows[0]).toEqual({ app_user: false, app_service: true });
    await expect(
      withActor(harness.app.pool, 'usr_out', (tx) =>
        tx.query(
          `INSERT INTO sessions (id, user_id, token, created_at, expires_at)
           VALUES ('sess_hack', 'usr_owner', 'deadbeef', $1, $2)`,
          [Date.now(), Date.now() + 1000],
        ),
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);

    // The DEFINER that replaced it keeps the own-row rule and hard-wires the
    // trusted columns, so it cannot be used to mint a foreign session either.
    await expect(
      withActor(harness.app.servicePool, 'usr_out', (tx) =>
        tx.query('SELECT issue_session($1, $2, $3, $4, $5, NULL, NULL, $4, $6, $7, $5)', [
          'sess_hack2',
          'usr_owner',
          'deadbeef2',
          Date.now(),
          Date.now() + 1000,
          'rft_hack2',
          'deadbeef2r',
        ]),
      ),
    ).rejects.toThrow(/session issue denied|current actor|42501/i);

    // Rotation now crosses a bearer-bound DEFINER, so app_user needs no direct refresh
    // INSERT or DELETE privilege; spent rows remain immutable reuse-detection history.
    const refreshGrants = await harness.owner.query<{ ins: boolean; del: boolean }>(
      `SELECT has_table_privilege('app_user', 'refresh_tokens', 'INSERT') AS ins,
              has_table_privilege('app_user', 'refresh_tokens', 'DELETE') AS del`,
    );
    expect(refreshGrants.rows[0]).toEqual({ ins: false, del: false });
    await expect(
      withActor(harness.app.pool, 'usr_out', (tx) =>
        tx.query(
          `INSERT INTO refresh_tokens (id, session_id, token_hash, created_at, expires_at)
           VALUES ('rft_hack', $1, 'deadbeef', $2, $3)`,
          [ownerSessionId, Date.now(), Date.now() + 1000],
        ),
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const obsoleteConsume = await harness.owner.query<{ signature: string | null }>(
      "SELECT to_regprocedure('consume_refresh_token(text,bigint)')::text AS signature",
    );
    expect(obsoleteConsume.rows[0]?.signature).toBeNull();
    await expect(
      withActor(harness.app.pool, null, (tx) =>
        tx.query('SELECT * FROM consume_refresh_token($1, $2)', [
          hashToken('rfr_missing'),
          Date.now(),
        ]),
      ),
    ).rejects.toThrow(/does not exist/i);
    expect(await harness.app.sessionUser(outsiderSession.token)).toMatchObject({ id: 'usr_out' });
  });

  it('counts only newly revoked live siblings across concurrent bulk revocations', async () => {
    await insertUser(harness.owner, {
      id: 'usr_bulk',
      email: 'bulk@local.test',
      username: 'bulkuser',
      password: 'password123',
    });
    const current = await harness.app.signIn('bulk@local.test', 'password123');
    await harness.app.signIn('bulk@local.test', 'password123');
    await harness.app.signIn('bulk@local.test', 'password123');
    await harness.app.reauthenticate(current.token, 'password123');
    const results = await Promise.all([
      harness.app.revokeOtherSessions(current.token),
      harness.app.revokeOtherSessions(current.token),
    ]);
    expect(results.map((result) => result.revoked).sort((a, b) => a - b)).toEqual([0, 2]);
  });

  it('returns the authenticated user when best-effort touch times out on a held row lock', async () => {
    await insertUser(harness.owner, {
      id: 'usr_touch',
      email: 'touch@local.test',
      username: 'touchuser',
      password: 'password123',
    });
    const signedIn = await harness.app.signIn('touch@local.test', 'password123');
    const holder = await harness.owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM sessions WHERE token = $1 FOR UPDATE', [
        hashToken(signedIn.token),
      ]);
      await expect(harness.app.sessionUser(signedIn.token)).resolves.toMatchObject({
        id: 'usr_touch',
      });
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }
  });
});
