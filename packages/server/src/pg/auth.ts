import {
  DomainError,
  isReservedUsername,
  isValidUsername,
  normalizeUsername,
} from '@multiplayer/domain';
import { hashPassword } from '../app.js';
import { emailsEqual, isTransportSafeEmail, normalizeEmail } from '../auth/constants.js';
import { randomToken } from '../auth/tokens.js';
import { createId, now } from '../ids.js';
import type { StoredUser, User } from '../models.js';
import type { AuthSessionResult } from '../query-types.js';
import { isUniqueViolation, mapUser } from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';
import { grantPersonalFree } from './personal-plan.js';
import { issueSessionTx } from './sessions.js';
import {
  clerkAppUserId,
  pendingUsernameSuffix,
  requireExternalSession,
  type ClerkIdentity,
} from '../auth/clerk-provider.js';
import { defaultBio, isDefaultBio } from '../default-bio.js';

interface LiveSessionRef {
  id: string;
  userId: string;
}

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

async function lookupAuthUserById(tx: PoolClient, userId: string): Promise<User | null> {
  const result = await tx.query('SELECT * FROM lookup_auth_user_by_id($1)', [userId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

async function lookupAuthUserByEmailCi(tx: PoolClient, email: string): Promise<User | null> {
  const result = await tx.query('SELECT * FROM lookup_auth_user_by_email_ci($1)', [email]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

/** Token lookup via WP2-B DEFINER (hashes the raw cookie; requires 0012). */
async function lookupLiveSessionByToken(
  tx: PoolClient,
  token: string,
  at: number,
): Promise<LiveSessionRef | null> {
  const result = await tx.query('SELECT id, user_id FROM lookup_live_session($1, $2)', [token, at]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return { id: asText(row.id, 'id'), userId: asText(row.user_id, 'userId') };
}

function newUnclaimedUser(input: { email: string; displayName: string; id?: string }): StoredUser {
  const id = input.id ?? createId('usr');
  const createdAt = now();
  return {
    id,
    email: input.email,
    username: `pending-${pendingUsernameSuffix(id)}`,
    displayName: input.displayName,
    passwordHash: hashPassword(randomToken('pw')),
    bio: defaultBio(input.displayName),
    locale: 'en',
    isPlatformAdmin: false,
    isJamHost: false,
    createdAt,
    usernameClaimedAt: null,
    emailVerifiedAt: null,
  };
}

/**
 * Runs a first-time sign-in block, retrying once if a concurrent completion won
 * the race to create the account.
 *
 * Two sign-ins of the same new person both see "no user" and both insert. The
 * loser would surface a raw driver error naming the unique index. On retry the
 * account exists, so the same block resolves it as a returning user.
 */
async function withSignupRaceRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return run();
  }
}

async function insertUnclaimedUserTx(
  tx: PoolClient,
  user: StoredUser,
  emailVerifiedAt: number | null,
): Promise<void> {
  await tx.query('SELECT insert_unclaimed_user($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
    user.id,
    user.email,
    user.username,
    user.displayName,
    user.passwordHash,
    user.bio,
    user.locale,
    user.createdAt,
    emailVerifiedAt,
  ]);
}

/**
 * Records that control of the account's mailbox has been proven.
 *
 * Trusted-role only: a self-settable verification flag is not a verification.
 * Idempotent in SQL (COALESCE keeps the first proof).
 */
async function markEmailVerifiedTx(tx: PoolClient, userId: string, at: number): Promise<void> {
  await tx.query('SELECT mark_email_verified($1, $2)', [userId, at]);
}

async function resolveClerkIdentity(
  ctx: PgContext,
  identity: ClerkIdentity,
): Promise<{ user: User; isNewUser: boolean; decidedAt: number }> {
  const userId = clerkAppUserId(identity.subject);
  const email = normalizeEmail(identity.email);
  if (!isTransportSafeEmail(email) || !Number.isFinite(identity.verifiedAt)) {
    throw new DomainError('UNAUTHORIZED', 'Email confirmation is required');
  }

  const completed = await withSignupRaceRetry(() =>
    withService(ctx.servicePool, null, async (tx) => {
      // Session issuance uses the database clock. Capture the account decision
      // there too so a faster application host does not reject a valid sign-in.
      const decision = await tx.query<{ decided_at: string }>(
        "SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint::text AS decided_at",
      );
      const decidedAt = Number(decision.rows[0]!.decided_at);
      // Held to commit: a Clerk deletion either committed first (refused here) or waits for this
      // account and then ends its sessions. Covers sessionless (MCP) resolution too.
      await tx.query('SELECT claim_external_user($1, $2)', ['clerk', identity.subject]).catch((error: unknown) => {
        if ((error as { code?: unknown })?.code === '28000') {
          throw new DomainError('UNAUTHORIZED', 'The Clerk user has ended');
        }
        throw error;
      });
      let user = await lookupAuthUserById(tx, userId);
      const emailOwner = await lookupAuthUserByEmailCi(tx, email);
      if (emailOwner && emailOwner.id !== userId) {
        throw new DomainError('CONFLICT', 'This email is already linked to another account');
      }
      if (user && !emailsEqual(user.email, email)) {
        throw new DomainError('CONFLICT', 'This account email changed; reconnect it before signing in');
      }

      const isNewUser = user == null;
      if (!user) {
        const created = newUnclaimedUser({ id: userId, email, displayName: identity.displayName });
        await insertUnclaimedUserTx(tx, created, identity.verifiedAt);
        user = await lookupAuthUserById(tx, userId);
        if (!user) throw new DomainError('INVALID_STATE', 'The account was not persisted');
      } else if (user.emailVerifiedAt == null) {
        await markEmailVerifiedTx(tx, user.id, identity.verifiedAt);
        user = (await lookupAuthUserById(tx, user.id)) ?? user;
      }

      return { user, isNewUser, decidedAt };
    }),
  );
  try {
    await grantPersonalFree(ctx, completed.user.id);
  } catch {
    // The idempotent entitlement heals on a later sign-in; auth already committed.
  }
  return completed;
}

export async function resolveClerkActor(
  ctx: PgContext,
  identity: ClerkIdentity,
): Promise<User> {
  return (await resolveClerkIdentity(ctx, identity)).user;
}

export async function completeClerkSignIn(
  ctx: PgContext,
  input: {
    identity: ClerkIdentity;
    ip?: string | null;
    userAgent?: string | null;
  },
): Promise<AuthSessionResult> {
  requireExternalSession(input.identity);
  // Refuse an ended Clerk session or user before the account is created, so it reserves nothing.
  // The claim inside the issuing transaction below is what serializes with revocation.
  const { externalSessionId, subject } = input.identity;
  await withService(ctx.servicePool, null, (tx) =>
    tx.query('SELECT claim_external_session($1, $2, $3)', ['clerk', externalSessionId, subject]),
  ).catch((error: unknown) => {
    if ((error as { code?: unknown })?.code === '28000') {
      throw new DomainError('UNAUTHORIZED', 'The Clerk session has ended');
    }
    throw error;
  });
  const resolved = await resolveClerkIdentity(ctx, input.identity);
  const issued = await withService(ctx.servicePool, resolved.user.id, async (tx) => {
    // Before issue_session's user lock: same order as revoke_external_sessions (key, then user).
    await tx.query('SELECT claim_external_session($1, $2, $3)', ['clerk', externalSessionId, subject]);
    const session = await issueSessionTx(tx, resolved.user.id, {
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    }, resolved.decidedAt);
    await tx.query('SELECT link_external_session($1, $2, $3, $4)', [
      session.session.id,
      'clerk',
      externalSessionId,
      subject,
    ]);
    return session;
  }).catch((error: unknown) => {
    // 28000: the Clerk session or user ended before this session could be linked to it.
    if ((error as { code?: unknown })?.code === '28000') {
      throw new DomainError('UNAUTHORIZED', 'The Clerk session has ended');
    }
    throw error;
  });
  return {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user: resolved.user,
    isNewUser: resolved.isNewUser,
    redirectTo: resolved.user.usernameClaimedAt == null ? '/auth/onboarding' : '/me',
  };
}

export async function claimUsername(
  ctx: PgContext,
  sessionToken: string,
  username: string,
): Promise<User> {
  // Bound to a live session: a user id is not a secret.
  const at = now();
  const session = await withActor(ctx.pool, null, (tx) =>
    lookupLiveSessionByToken(tx, sessionToken, at),
  );
  // UNAUTHORIZED matches the other session-gated methods.
  if (!session) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  const userId = session.userId;
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query('SELECT * FROM lookup_user_for_actor($1, true)', [userId]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'User not found');
    const user = mapUser(row);
    const normalized = normalizeUsername(username);
    if (!isValidUsername(username)) {
      throw new DomainError('INVALID_STATE', 'Invalid username');
    }
    if (isReservedUsername(username)) {
      throw new DomainError('CONFLICT', 'Username unavailable');
    }
    if (user.usernameClaimedAt != null) {
      throw new DomainError('CONFLICT', 'Username already claimed');
    }
    const claimedAt = at;
    const parkedProfile =
      user.displayName === user.username && isDefaultBio(user.bio, user.username);
    try {
      await tx.query(
        `UPDATE users
            SET username = $1,
                username_claimed_at = $2,
                display_name = CASE WHEN $4 THEN $1 ELSE display_name END,
                bio = CASE WHEN $4 THEN $5 ELSE bio END
          WHERE id = $3`,
        [normalized, claimedAt, userId, parkedProfile, defaultBio(normalized)],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DomainError('CONFLICT', 'Username unavailable');
      }
      throw error;
    }
    return {
      ...user,
      username: normalized,
      usernameClaimedAt: claimedAt,
      displayName: parkedProfile ? normalized : user.displayName,
      bio: parkedProfile ? defaultBio(normalized) : user.bio,
    };
  });
}
