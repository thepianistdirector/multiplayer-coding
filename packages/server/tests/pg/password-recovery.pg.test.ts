import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { hashToken } from '../../src/auth/tokens.js';
import { issueSessionTx } from '../../src/pg/sessions.js';
import { withActor, withService } from '../../src/pg/client.js';
import { openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

// The app no longer offers password recovery (Clerk owns passwords), but its database objects
// stay until a migration drops them, so their permissions and locking are still guarded here.
const identity = {
  subject: 'user_2RecoveryRaces000000000000',
  email: 'recovery-races@example.com', displayName: 'Recovery Races', source: 'email' as const,
  verifiedAt: Date.now() - 1000,
  externalSessionId: 'sess_recovery',
};

describe.skipIf(!PG_ENABLED)('password recovery transaction boundaries', () => {
  let harness: PgHarness;
  beforeAll(async () => { harness = await openPgHarness(); });
  beforeEach(async () => { await resetHarness(harness); });
  afterAll(async () => { await harness?.close(); });

  async function decision(tx: Pick<PoolClient, 'query'> = harness.owner) {
    const result = await tx.query<{ at: string }>(
      'SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint::text AS at',
    );
    return Number(result.rows[0]!.at);
  }

  async function beginRecovery(userId: string) {
    const tx = await harness.app.servicePool.connect();
    await tx.query('BEGIN');
    await tx.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    await tx.query('SELECT invalidate_sessions_after_password_recovery($1)', [userId]);
    return tx;
  }

  async function waitForBlocked(queryPart: string) {
    const until = Date.now() + 2000;
    while (Date.now() < until) {
      const result = await harness.owner.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'
           AND strpos(query, $1) > 0`, [queryPart],
      );
      if (result.rowCount) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Expected blocked database operation: ${queryPart}`);
  }

  it('denies app_user, missing actor and mismatched actor even with a real target user', async () => {
    const first = await harness.app.completeClerkSignIn({ identity });
    await expect(withActor(harness.app.pool, first.user.id, (tx) =>
      tx.query('SELECT invalidate_sessions_after_password_recovery($1)', [first.user.id]),
    )).rejects.toMatchObject({ code: '42501' });
    for (const actor of [null, 'usr_unrelated']) {
      await expect(withService(harness.app.servicePool, actor, (tx) =>
        tx.query('SELECT invalidate_sessions_after_password_recovery($1)', [first.user.id]),
      )).rejects.toMatchObject({ code: '42501' });
    }
    await expect(withActor(harness.app.pool, first.user.id, (tx) =>
      tx.query('INSERT INTO session_recovery_fences VALUES ($1, 0, 0)', [first.user.id]),
    )).rejects.toMatchObject({ code: '42501' });
    await expect(harness.app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
  });

  it('rolls back every revocation and the fence if replacement issuance fails', async () => {
    const first = await harness.app.completeClerkSignIn({ identity });
    const existing = await harness.owner.query<{ id: string }>('SELECT id FROM sessions WHERE token = $1', [hashToken(first.token)]);
    await expect(withService(harness.app.servicePool, first.user.id, async (tx) => {
      await tx.query('SELECT invalidate_sessions_after_password_recovery($1)', [first.user.id]);
      await tx.query('SELECT issue_session($1,$2,$3,0,0,NULL,NULL,$4,$5,$6,0)', [
        existing.rows[0]!.id, first.user.id, hashToken('replacement'), await decision(tx), 'rft_duplicate', hashToken('refresh'),
      ]);
    })).rejects.toMatchObject({ code: '23505' });
    expect((await harness.owner.query('SELECT * FROM session_recovery_fences')).rowCount).toBe(0);
    await expect(harness.app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
    await expect(harness.app.refreshSession(first.refreshToken)).resolves.toMatchObject({ user: { id: first.user.id } });
  });

  it('fences delayed pre-recovery issuance while permitting the recovery transaction replacement', async () => {
    const first = await harness.app.completeClerkSignIn({ identity });
    const decidedAt = await decision();
    const tx = await beginRecovery(first.user.id);
    let delayed: Promise<unknown> | undefined;
    try {
      delayed = withService(harness.app.servicePool, first.user.id, (other) =>
        issueSessionTx(other, first.user.id, undefined, decidedAt),
      ).then(() => ({ issued: true }), (error: unknown) => error);
      await waitForBlocked('issue_session(');
      const replacement = await issueSessionTx(tx, first.user.id, undefined, decidedAt);
      await tx.query('COMMIT');
      await expect(delayed).resolves.toMatchObject({ code: 'CONFLICT' });
      await expect(harness.app.sessionUser(replacement.token)).resolves.toMatchObject({ id: first.user.id });
      expect((await harness.owner.query('SELECT id FROM sessions WHERE user_id=$1 AND revoked_at IS NULL', [first.user.id])).rowCount).toBe(1);
    } finally {
      await tx.query('ROLLBACK');
      tx.release();
      await delayed;
    }
  });

  it('denies a refresh queued behind recovery without revoking its replacement', async () => {
    const first = await harness.app.completeClerkSignIn({ identity });
    const tx = await beginRecovery(first.user.id);
    let refresh: Promise<unknown> | undefined;
    try {
      refresh = harness.app.refreshSession(first.refreshToken).then(() => ({ issued: true }), (error: unknown) => error);
      await waitForBlocked('rotate_refresh_token(');
      const replacement = await issueSessionTx(tx, first.user.id, undefined, await decision(tx));
      await tx.query('COMMIT');
      await expect(refresh).resolves.toMatchObject({ code: 'UNAUTHORIZED' });
      await expect(harness.app.sessionUser(replacement.token)).resolves.toMatchObject({ id: first.user.id });
      await expect(harness.app.refreshSession(replacement.refreshToken)).resolves.toMatchObject({ user: { id: first.user.id } });
    } finally {
      await tx.query('ROLLBACK');
      tx.release();
      await refresh;
    }
  });

  it('retires a refresh descendant committed ahead of a waiting recovery', async () => {
    const first = await harness.app.completeClerkSignIn({ identity });
    const tx = await harness.app.pool.connect();
    let recovery: Promise<unknown> | undefined;
    try {
      await tx.query('BEGIN');
      const rotated = await tx.query('SELECT * FROM rotate_refresh_token($1,$2,$3,$4)', [
        hashToken(first.refreshToken), hashToken('race-session'), 'rft_race', hashToken('race-refresh'),
      ]);
      expect(rotated.rows[0]?.outcome).toBe('ROTATED');
      recovery = withService(harness.app.servicePool, first.user.id, async (other) => {
        const decidedAt = await decision(other);
        await other.query('SELECT invalidate_sessions_after_password_recovery($1)', [first.user.id]);
        return issueSessionTx(other, first.user.id, undefined, decidedAt);
      });
      // Exercise the same invalidation/issuance transaction as recovery completion,
      // independently of its earlier idempotent entitlement-repair transaction.
      await waitForBlocked('invalidate_sessions_after_password_recovery(');
      await tx.query('COMMIT');
      await recovery;
      await expect(harness.app.sessionUser('race-session')).resolves.toBeNull();
      await expect(harness.app.refreshSession('race-refresh')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      const rows = await harness.owner.query('SELECT consumed_at FROM refresh_tokens WHERE id=$1', ['rft_race']);
      expect(rows.rows[0]?.consumed_at).not.toBeNull();
    } finally {
      await tx.query('ROLLBACK');
      tx.release();
      await recovery;
    }
  });

  it('uses database time for recovery and permits later ordinary sign-in with a skewed host clock', async () => {
    const first = await harness.app.completeClerkSignIn({ identity });
    const actualNow = Date.now.bind(Date);
    const skew = vi.spyOn(Date, 'now').mockImplementation(() => actualNow() + 90000);
    try {
      const recovery = await withService(harness.app.servicePool, first.user.id, async (tx) => {
        const decidedAt = await decision(tx);
        await tx.query('SELECT invalidate_sessions_after_password_recovery($1)', [first.user.id]);
        return issueSessionTx(tx, first.user.id, undefined, decidedAt);
      });
      const returned = await harness.app.completeClerkSignIn({ identity });
      await expect(harness.app.sessionUser(first.token)).resolves.toBeNull();
      await expect(harness.app.sessionUser(recovery.token)).resolves.toMatchObject({ id: first.user.id });
      await expect(harness.app.sessionUser(returned.token)).resolves.toMatchObject({ id: first.user.id });
      const fence = await harness.owner.query<{ invalidated_at: string }>('SELECT invalidated_at FROM session_recovery_fences WHERE user_id=$1', [first.user.id]);
      expect(Number(fence.rows[0]!.invalidated_at)).toBeLessThan(Date.now() - 60000);
    } finally { skew.mockRestore(); }
  });
});
