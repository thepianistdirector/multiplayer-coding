import { DomainError } from '@multiplayer/domain';
import { hashPassword, verifyPassword } from '../app.js';
import {
  REFRESH_TTL_MS,
  SESSION_TTL_MS,
} from '../auth/constants.js';
import { externalRevocationTarget } from '../auth/clerk-provider.js';
import { reauthRequiredError } from '../auth/errors.js';
import { hashToken, randomToken } from '../auth/tokens.js';
import { createId, now } from '../ids.js';
import type { Session, User } from '../models.js';
import type { SessionSummary } from '../query-types.js';
import {
  asEpoch,
  asEpochOrNull,
  loadUser,
  lockUserLogin,
  lookupPasswordHashForLogin,
  lookupSessionUser,
  lookupUserByEmail,
  setActor,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';
import { grantPersonalFree } from './personal-plan.js';

const UNKNOWN_USER_PASSWORD_HASH = hashPassword('__multiplayer_unknown_user__');

function unauthorized(): never {
  throw new DomainError('UNAUTHORIZED', 'Unauthorized');
}

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asTextOrNull(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asText(value, field);
}

function mapSession(row: Record<string, unknown>): Session {
  return {
    id: asText(row.id, 'id'),
    userId: asText(row.user_id, 'userId'),
    token: asText(row.token, 'token'),
    createdAt: asEpoch(row.created_at),
    expiresAt: asEpoch(row.expires_at),
    revokedAt: asEpochOrNull(row.revoked_at),
    lastUsedAt: asEpochOrNull(row.last_used_at),
    reauthenticatedAt: asEpochOrNull(row.reauthenticated_at),
    ip: asTextOrNull(row.ip, 'ip'),
    userAgent: asTextOrNull(row.user_agent, 'userAgent'),
  };
}

async function lookupLiveSession(
  tx: PoolClient,
  token: string,
  at = now(),
): Promise<Session | null> {
  const result = await tx.query('SELECT * FROM lookup_live_session($1, $2)', [token, at]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapSession(row) : null;
}

async function requireLiveSession(tx: PoolClient, token: string, at = now()): Promise<Session> {
  const session = await lookupLiveSession(tx, token, at);
  if (!session) unauthorized();
  return session;
}

function isRecentReauthDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '42501' &&
    'message' in error &&
    (error as { message?: unknown }).message === 'recent reauthentication required'
  );
}

/**
 * Mint a hashed session + refresh row. Caller must already `setActor` to `userId`
 * (password sign-in and WP2-A OAuth/magic-link completion).
 */
export async function issueSessionTx(
  tx: PoolClient,
  userId: string,
  meta: { ip?: string | null; userAgent?: string | null } | undefined,
  // When the authorization behind this session was decided. issue_session refuses a
  // decision older than an account transfer or password recovery. The lock only orders
  // the insert and does not revalidate what the caller concluded before waiting.
  // Callers with no earlier decision pass the instant they are issuing at.
  decidedAt: number,
): Promise<{ token: string; refreshToken: string; session: Session }> {
  const createdAt = now();
  const token = randomToken('tok');
  const refreshToken = randomToken('rfr');
  const session: Session = {
    id: createId('sess'),
    userId,
    token: hashToken(token),
    createdAt,
    expiresAt: createdAt + SESSION_TTL_MS,
    revokedAt: null,
    lastUsedAt: null,
    reauthenticatedAt: null,
    ip: meta?.ip ?? null,
    userAgent: meta?.userAgent ?? null,
  };
  // Both rows through the DEFINER, not a direct INSERT. app_user holds neither INSERT
  // nor DELETE on sessions, because either one let an actor place (or replace) its own
  // row with reauthenticated_at already set and skip the step-up gate. The refresh row
  // moved inside the same function in 0022 so that a completion can mint a session in
  // the transaction that consumed its token — app_service has INSERT on neither table,
  // and that grant restriction is what previously forced a second transaction and the
  // burned-token seams a reviewer reproduced.
  await tx.query('SELECT issue_session($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)', [
    session.id,
    userId,
    session.token,
    createdAt,
    session.expiresAt,
    session.ip,
    session.userAgent,
    decidedAt,
    createId('rft'),
    hashToken(refreshToken),
    createdAt + REFRESH_TTL_MS,
  ]);
  const durable = await tx.query('SELECT * FROM sessions WHERE id = $1', [session.id]);
  const durableRow = durable.rows[0] as Record<string, unknown> | undefined;
  if (!durableRow) throw new DomainError('INVALID_STATE', 'Issued session was not persisted');
  return { token, refreshToken, session: mapSession(durableRow) };
}

export async function signIn(
  ctx: PgContext,
  email: string,
  password: string,
): Promise<{ token: string; refreshToken: string; user: User }> {
  // Storage is canonical (lower(email)) from 0014 onward, so the lookups must be
  // case-insensitive too: otherwise an address accepted at registration is
  // rejected at sign-in. Normalizing here as well keeps the two DEFINER lookups
  // agreeing with the in-memory backend on exactly which string is compared.
  const normalizedEmail = email.toLowerCase().trim();
  // The database clock defines the authorization fence. Capturing it in the same
  // trusted read that obtains the password material prevents a forged Node clock
  // from ordering this decision around an account transfer.
  // Read, then verify, then lock — in three steps rather than one transaction.
  //
  // Round 9 put FOR UPDATE in the lookup so that the transaction reading the hash
  // was the one inserting the session. Correct serialization, wrong placement: the
  // same transaction then runs scrypt while holding the user row, so a flood of
  // sign-in attempts could stall an account transfer indefinitely. Verification now
  // happens with no lock and no connection held, and the lock is taken afterwards
  // only long enough to confirm the hash has not changed and issue the session.
  // On the service pool, both halves of it.
  //
  // 0023 revoked EXECUTE on lookup_password_hash_for_login and lock_user_login from
  // app_user. A reviewer showed why the second one mattered: its login-only guard treats
  // an unset GUC as the permitted case, so any holder of app_user credentials could lock
  // an arbitrary user row by id and hold it for as long as it kept a transaction open —
  // and the lock_timeout defaults bound the waiter, not the holder. Round 12 took the
  // hash out of the return value and left the lock primitive itself reachable.
  const looked = await withService(ctx.servicePool, null, async (tx) => {
    const decision = await tx.query<{ decided_at: string }>(
      "SELECT (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint::text AS decided_at",
    );
    return {
      passwordHash: await lookupPasswordHashForLogin(tx, normalizedEmail),
      user: await lookupUserByEmail(tx, normalizedEmail),
      decidedAt: Number(decision.rows[0]!.decided_at),
    };
  });
  // Always run the KDF, including for an unknown address, so the response time does
  // not answer whether the account exists.
  const ok = verifyPassword(password, looked.passwordHash ?? UNKNOWN_USER_PASSWORD_HASH);
  const user = looked.user;
  if (!user || !ok) {
    throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
  }
  const signedIn = await withService(ctx.servicePool, null, async (tx) => {
    // The re-read under the lock is what keeps the round-9 property: a transfer that
    // committed while scrypt was running has already retired this password, and
    // without this check the session would be issued against a hash that no longer
    // exists — the exact interleaving two reviewers exploited.
    // The comparison happens in the database, under the lock, and only a boolean
    // comes back. 0020 returned the hash to compare here, which handed any app_user
    // connection a way to read an arbitrary account's hash by id and hold its row.
    const stillCurrent = await lockUserLogin(tx, user.id, looked.passwordHash);
    if (!stillCurrent) {
      throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
    }
    await setActor(tx, user.id);
    const issued = await issueSessionTx(tx, user.id, undefined, looked.decidedAt);
    return {
      token: issued.token,
      refreshToken: issued.refreshToken,
      user,
    };
  });
  // Account authentication is already durable. Entitlement provisioning is
  // idempotent and heals here after a transient signup-time grant failure.
  try {
    await grantPersonalFree(ctx, user.id);
  } catch {
    // Nonfatal: the next successful sign-in retries the same grant.
  }
  return signedIn;
}

export async function sessionUser(ctx: PgContext, token: string | null): Promise<User | null> {
  if (!token) return null;
  const user = await withActor(ctx.pool, null, (tx) => lookupSessionUser(tx, token));
  if (!user) return null;
  // Usage telemetry is best-effort. Isolating it prevents a contended session
  // row from aborting the already-authorized lookup transaction.
  try {
    await withActor(ctx.pool, null, (tx) =>
      tx.query('SELECT touch_session($1, $2)', [hashToken(token), now()]),
    );
  } catch {
    // Authentication succeeded; a missed touch is safe to retry later.
  }
  return user;
}

export async function listSessions(ctx: PgContext, sessionToken: string): Promise<SessionSummary[]> {
  return withActor(ctx.pool, null, async (tx) => {
    const current = await requireLiveSession(tx, sessionToken);
    await setActor(tx, current.userId);
    const result = await tx.query(
      `SELECT id, created_at, expires_at, last_used_at, reauthenticated_at, ip, user_agent
       FROM sessions
       WHERE user_id = $1 AND revoked_at IS NULL
         AND expires_at >
           (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
       ORDER BY created_at ASC, id ASC`,
      [current.userId],
    );
    return (result.rows as Record<string, unknown>[]).map((row) => ({
      id: asText(row.id, 'id'),
      createdAt: asEpoch(row.created_at),
      expiresAt: asEpoch(row.expires_at),
      lastUsedAt: asEpochOrNull(row.last_used_at),
      reauthenticatedAt: asEpochOrNull(row.reauthenticated_at),
      ip: asTextOrNull(row.ip, 'ip'),
      userAgent: asTextOrNull(row.user_agent, 'userAgent'),
      current: row.id === current.id,
    }));
  });
}

export async function revokeSession(
  ctx: PgContext,
  sessionToken: string,
  sessionId: string,
): Promise<void> {
  return withActor(ctx.pool, null, async (tx) => {
    const current = await requireLiveSession(tx, sessionToken);
    await setActor(tx, current.userId);
    try {
      const revoked = await tx.query<{ revoke_session_guarded: boolean }>(
        'SELECT revoke_session_guarded($1, $2)',
        [hashToken(sessionToken), sessionId],
      );
      if (revoked.rows[0]?.revoke_session_guarded !== true) {
        throw new DomainError('NOT_FOUND', 'Session not found');
      }
    } catch (error) {
      if (isRecentReauthDenied(error)) throw reauthRequiredError();
      throw error;
    }
  });
}

export async function revokeExternalSessions(
  ctx: PgContext,
  input: { provider: 'clerk'; externalSessionId?: string; userSubject?: string },
): Promise<number> {
  const target = externalRevocationTarget(input);
  return withService(ctx.servicePool, null, async (tx) => {
    const result = await tx.query<{ revoked: number }>(
      'SELECT revoke_external_sessions($1, $2, $3, $4) AS revoked',
      ['clerk', target.externalSessionId, target.userId, target.externalUserId],
    );
    return Number(result.rows[0]?.revoked ?? 0);
  });
}

export async function revokeOtherSessions(
  ctx: PgContext,
  sessionToken: string,
): Promise<{ revoked: number }> {
  return withActor(ctx.pool, null, async (tx) => {
    const current = await requireLiveSession(tx, sessionToken);
    await setActor(tx, current.userId);
    try {
      const revoked = await tx.query<{ revoke_other_sessions_guarded: number | string }>(
        'SELECT revoke_other_sessions_guarded($1)',
        [hashToken(sessionToken)],
      );
      const count = Number(revoked.rows[0]?.revoke_other_sessions_guarded ?? -1);
      if (count < 0) unauthorized();
      return { revoked: count };
    } catch (error) {
      if (isRecentReauthDenied(error)) throw reauthRequiredError();
      throw error;
    }
  });
}

export async function signOut(ctx: PgContext, sessionToken: string): Promise<void> {
  return withActor(ctx.pool, null, async (tx) => {
    const session = await requireLiveSession(tx, sessionToken);
    await setActor(tx, session.userId);
    const revoked = await tx.query<{ revoke_session_guarded: boolean }>(
      'SELECT revoke_session_guarded($1, $2)',
      [hashToken(sessionToken), session.id],
    );
    if (revoked.rows[0]?.revoke_session_guarded !== true) unauthorized();
  });
}

export async function refreshSession(
  ctx: PgContext,
  refreshToken: string,
): Promise<{ token: string; refreshToken: string; user: User }> {
  const nextToken = randomToken('tok');
  const nextRefresh = randomToken('rfr');
  const issued = await withActor(ctx.pool, null, async (tx) => {
    const result = await tx.query<{
      outcome: 'ROTATED' | 'REUSED' | 'GRACE' | 'INVALID';
      user_id: string | null;
    }>('SELECT * FROM rotate_refresh_token($1, $2, $3, $4)', [
      hashToken(refreshToken),
      hashToken(nextToken),
      createId('rft'),
      hashToken(nextRefresh),
    ]);
    const row = result.rows[0];
    if (!row || row.outcome !== 'ROTATED' || !row.user_id) return null;
    await setActor(tx, row.user_id);
    const user = await loadUser(tx, row.user_id);
    return { token: nextToken, refreshToken: nextRefresh, user };
  });
  if (!issued) unauthorized();
  return issued;
}

export async function reauthenticate(
  ctx: PgContext,
  sessionToken: string,
  password: string,
): Promise<void> {
  // The key derivation happens between transactions, not inside one — the same split
  // signIn got in round 11. scrypt is deliberately slow, and holding a pooled
  // connection (and, before 0020, a row lock) across it made a step-up a lever on
  // throughput. A reviewer pointed out I had fixed only one of the two callers.
  const looked = await withActor(ctx.pool, null, async (tx) => {
    const live = await requireLiveSession(tx, sessionToken);
    const user = await lookupSessionUser(tx, sessionToken);
    if (!user) unauthorized();
    return { live, email: user.email };
  });
  // The hash read is a trusted call now: 0023 took EXECUTE on it away from app_user, so
  // the only two callers that compare a password both go through the service pool. The
  // session was already validated above as the actor, on the actor's own pool.
  const passwordHash = await withService(ctx.servicePool, null, (tx) =>
    lookupPasswordHashForLogin(tx, looked.email),
  );
  if (!verifyPassword(password, passwordHash ?? UNKNOWN_USER_PASSWORD_HASH)) {
    throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
  }
  // The step-up flag is the thing the membership gate trusts, so it is not
  // self-writable by app_user (0014 column grants). Stamping it is a trusted
  // write, gated behind the password check above.
  // Only onto a session that is still live. The revoked_at/expires_at conditions matter
  // now that verification happens outside the transaction: a revoke landing during key
  // derivation would otherwise be stamped as freshly stepped-up, and a reviewer noted
  // app_service is the one role the sessions trigger cannot stop from doing that.
  const session = looked.live;
  const stamped = await withService(ctx.servicePool, session.userId, (tx) =>
    tx.query<{ stamp_session_reauth_by_bearer: boolean }>(
      'SELECT stamp_session_reauth_by_bearer($1)',
      [hashToken(sessionToken)],
    ),
  );
  // The predicate above is only half a check without this. Verification now happens
  // outside the transaction, so a revoke can land while the key is being derived; the
  // UPDATE then matches nothing and this returned void, telling the caller the step-up
  // succeeded on a session that no longer exists. Reported as fire-and-forget by a
  // reviewer, who was right that the missing rowCount check is the defect regardless of
  // whether the interleaving is easy to hit.
  if (stamped.rows[0]?.stamp_session_reauth_by_bearer !== true) {
    throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  }
}

export async function requireRecentReauth(ctx: PgContext, sessionToken: string): Promise<void> {
  return withActor(ctx.pool, null, async (tx) => {
    const session = await requireLiveSession(tx, sessionToken);
    await setActor(tx, session.userId);
    const recent = await tx.query<{ session_has_recent_reauth: boolean }>(
      'SELECT session_has_recent_reauth($1)',
      [hashToken(sessionToken)],
    );
    if (recent.rows[0]?.session_has_recent_reauth !== true) throw reauthRequiredError();
  });
}
