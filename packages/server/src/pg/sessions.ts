import { DomainError } from '@multiplayer/domain';
import { hashPassword, verifyPassword } from '../app.js';
import { createId, now } from '../ids.js';
import type { Session, User } from '../models.js';
import type { SessionSummary } from '../query-types.js';
import {
  lookupPasswordHashForLogin,
  lookupSessionUser,
  lookupUserByEmail,
  setActor,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor } from './client.js';
import { notImplemented } from './not-implemented.js';

const UNKNOWN_USER_PASSWORD_HASH = hashPassword('__multiplayer_unknown_user__');

/**
 * Transitional Wave-1 issuance (WP2-F).
 *
 * Session tokens are still stored raw in `sessions.token` (id === token === `sess_*`).
 * `refresh_tokens` does not exist until migration 0012 / WP2-B, so this returns
 * `{ token, refreshToken: token, session }` from the current sessions INSERT.
 * WP2-B upgrades this to hashed tokens + a refresh row while keeping the signature.
 */
export async function issueSessionTx(
  tx: PoolClient,
  userId: string,
  _meta?: { ip?: string | null; userAgent?: string | null },
): Promise<{ token: string; refreshToken: string; session: Session }> {
  const token = createId('sess');
  const createdAt = now();
  const expiresAt = createdAt + 7 * 24 * 3600_000;
  await tx.query(
    `INSERT INTO sessions (id, user_id, token, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [token, userId, token, createdAt, expiresAt],
  );
  const session: Session = {
    id: token,
    userId,
    token,
    createdAt,
    expiresAt,
    revokedAt: null,
    lastUsedAt: null,
    reauthenticatedAt: null,
    ip: _meta?.ip ?? null,
    userAgent: _meta?.userAgent ?? null,
  };
  return { token, refreshToken: token, session };
}

export async function signIn(
  ctx: PgContext,
  email: string,
  password: string,
): Promise<{ token: string; refreshToken: string; user: User }> {
  return withActor(ctx.pool, null, async (tx) => {
    const passwordHash = await lookupPasswordHashForLogin(tx, email);
    const user = await lookupUserByEmail(tx, email);
    const ok = verifyPassword(password, passwordHash ?? UNKNOWN_USER_PASSWORD_HASH);
    if (!user || !ok) {
      throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
    }
    await setActor(tx, user.id);
    const token = createId('sess');
    const createdAt = now();
    await tx.query(
      `INSERT INTO sessions (id, user_id, token, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [token, user.id, token, createdAt, createdAt + 7 * 24 * 3600_000],
    );
    return {
      token,
      refreshToken: token,
      user: { ...user, passwordHash: passwordHash ?? user.passwordHash },
    };
  });
}

export async function sessionUser(ctx: PgContext, token: string | null): Promise<User | null> {
  if (!token) return null;
  return withActor(ctx.pool, null, (tx) => lookupSessionUser(tx, token));
}

export async function listSessions(_ctx: PgContext, _sessionToken: string): Promise<SessionSummary[]> {
  notImplemented('listSessions');
}

export async function revokeSession(
  _ctx: PgContext,
  _sessionToken: string,
  _sessionId: string,
): Promise<void> {
  notImplemented('revokeSession');
}

export async function revokeOtherSessions(
  _ctx: PgContext,
  _sessionToken: string,
): Promise<{ revoked: number }> {
  notImplemented('revokeOtherSessions');
}

export async function signOut(_ctx: PgContext, _sessionToken: string): Promise<void> {
  notImplemented('signOut');
}

export async function refreshSession(
  _ctx: PgContext,
  _refreshToken: string,
): Promise<{ token: string; refreshToken: string; user: User }> {
  notImplemented('refreshSession');
}

export async function reauthenticate(
  _ctx: PgContext,
  _sessionToken: string,
  _password: string,
): Promise<void> {
  notImplemented('reauthenticate');
}

export async function requireRecentReauth(_ctx: PgContext, _sessionToken: string): Promise<void> {
  notImplemented('requireRecentReauth');
}
