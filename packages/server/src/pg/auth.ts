import { loadConfig } from '@multiplayer/config';
import {
  DomainError,
  isReservedUsername,
  isValidUsername,
  normalizeUsername,
} from '@multiplayer/domain';
import { hashPassword } from '../app.js';
import {
  emailsEqual,
  isPlaceholderEmail,
  isTransportSafeEmail,
  MAGIC_LINK_TTL_MS,
  normalizeEmail,
  OAUTH_STATE_TTL_MS,
  renderAuthMail,
} from '../auth/constants.js';
import {
  exchangeGitHubCodeWithDeadline,
  normalizeGitHubOAuthIdentity,
  type GitHubOAuthIdentity,
} from '../auth/providers.js';
import { sanitizeRedirect } from '../auth/redirects.js';
import {
  generatePkcePair,
  hashToken,
  placeholderEmailFor,
  randomToken,
} from '../auth/tokens.js';
import { createId, now } from '../ids.js';
import type { StoredUser, User } from '../models.js';
import type { AuthSessionResult } from '../query-types.js';
import {
  isUniqueViolation,
  mapUser,
  setActor,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';
import { grantPersonalFree } from './personal-plan.js';
import { issueSessionTx } from './sessions.js';
import { type SupabaseVerifiedIdentity } from '../auth/supabase-provider.js';
import { identityAppUserId, pendingUsernameSuffix, requireExternalSession } from '../auth/clerk-provider.js';
import { defaultBio, isDefaultBio } from '../default-bio.js';


type AuthPurpose = 'sign_in' | 'reauth' | 'verify';

interface OAuthClaimRow {
  id: string;
  stateHash: string;
  provider: string;
  purpose: AuthPurpose;
  sessionId: string | null;
  redirectTo: string;
  codeVerifier: string | null;
  phase: 'pending' | 'staged';
}

interface StagedOAuthStateRow {
  id: string;
  stateHash: string;
  purpose: AuthPurpose;
  sessionId: string | null;
  redirectTo: string;
  identity: GitHubOAuthIdentity;
  stagedAt: number;
  consumedAt: number;
}

interface MagicLinkRow {
  id: string;
  email: string;
  userId: string | null;
  purpose: AuthPurpose;
  sessionId: string | null;
  redirectTo: string;
  consumedAt: number;
}

interface OAuthIdentityRow {
  id: string;
  userId: string;
  provider: string;
  providerUserId: string;
  login: string;
}

interface LiveSessionRef {
  id: string;
  userId: string;
}

function isPrivilegeDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '42501'
  );
}

function config() {
  return loadConfig();
}

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asTextOrNull(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asText(value, field);
}

function asAuthPurpose(value: unknown): AuthPurpose {
  if (value === 'sign_in' || value === 'reauth' || value === 'verify') return value;
  throw new DomainError('INVALID_STATE', 'Invalid auth purpose');
}

function asEpoch(value: unknown, field: string): number {
  const epoch = typeof value === 'number' ? value : Number(value);
  if (Number.isFinite(epoch)) return epoch;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function notFound(): never {
  throw new DomainError('NOT_FOUND', 'Not found');
}

function mapOAuthClaim(row: Record<string, unknown>): OAuthClaimRow {
  const phase = asText(row.phase, 'phase');
  if (phase !== 'pending' && phase !== 'staged') {
    throw new DomainError('INVALID_STATE', 'Invalid oauth phase');
  }
  return {
    id: asText(row.id, 'id'),
    stateHash: asText(row.state_hash, 'stateHash'),
    provider: asText(row.provider, 'provider'),
    purpose: asAuthPurpose(row.purpose),
    sessionId: asTextOrNull(row.session_id, 'sessionId'),
    redirectTo: asText(row.redirect_to, 'redirectTo'),
    codeVerifier: asTextOrNull(row.code_verifier, 'codeVerifier'),
    phase,
  };
}

function mapStagedOAuthState(row: Record<string, unknown>): StagedOAuthStateRow {
  return {
    id: asText(row.id, 'id'),
    stateHash: asText(row.state_hash, 'stateHash'),
    purpose: asAuthPurpose(row.purpose),
    sessionId: asTextOrNull(row.session_id, 'sessionId'),
    redirectTo: asText(row.redirect_to, 'redirectTo'),
    identity: {
      provider: 'github',
      providerUserId: asText(row.provider_user_id, 'providerUserId'),
      login: asText(row.login, 'login'),
      email: asTextOrNull(row.email, 'email'),
      displayName: asText(row.display_name, 'displayName'),
    },
    stagedAt: asEpoch(row.staged_at, 'stagedAt'),
    consumedAt: asEpoch(row.consumed_at, 'consumedAt'),
  };
}

function mapMagicLink(row: Record<string, unknown>): MagicLinkRow {
  return {
    id: asText(row.id, 'id'),
    email: asText(row.email, 'email'),
    userId: asTextOrNull(row.user_id, 'userId'),
    purpose: asAuthPurpose(row.purpose),
    sessionId: asTextOrNull(row.session_id, 'sessionId'),
    redirectTo: asText(row.redirect_to, 'redirectTo'),
    consumedAt: asEpoch(row.consumed_at, 'consumedAt'),
  };
}

function mapOAuthIdentity(row: Record<string, unknown>): OAuthIdentityRow {
  return {
    id: asText(row.id, 'id'),
    userId: asText(row.user_id, 'userId'),
    provider: asText(row.provider, 'provider'),
    providerUserId: asText(row.provider_user_id, 'providerUserId'),
    login: asText(row.login, 'login'),
  };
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

async function lookupOAuthIdentity(
  tx: PoolClient,
  providerUserId: string,
): Promise<OAuthIdentityRow | null> {
  const result = await tx.query('SELECT * FROM lookup_oauth_identity($1, $2)', [
    'github',
    providerUserId,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapOAuthIdentity(row) : null;
}

async function lookupOAuthIdentityService(
  tx: PoolClient,
  providerUserId: string,
): Promise<OAuthIdentityRow | null> {
  const result = await tx.query('SELECT * FROM lookup_oauth_identity_service($1, $2)', [
    'github',
    providerUserId,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapOAuthIdentity(row) : null;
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

async function lookupLiveSessionById(
  tx: PoolClient,
  sessionId: string,
  at: number,
): Promise<LiveSessionRef | null> {
  const result = await tx.query('SELECT id, user_id FROM lookup_live_session_by_id($1, $2)', [
    sessionId,
    at,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return { id: asText(row.id, 'id'), userId: asText(row.user_id, 'userId') };
}

async function resolveAuthPurpose(
  tx: PoolClient,
  reauthSessionToken: string | null | undefined,
  at: number,
): Promise<{ purpose: AuthPurpose; sessionId: string | null }> {
  if (!reauthSessionToken) return { purpose: 'sign_in', sessionId: null };
  const session = await lookupLiveSessionByToken(tx, reauthSessionToken, at);
  if (!session) return { purpose: 'sign_in', sessionId: null };
  return { purpose: 'reauth', sessionId: session.id };
}

async function linkOAuthIdentityTx(
  tx: PoolClient,
  input: {
    userId: string;
    providerUserId: string;
    login: string;
    stateHash: string;
    at: number;
  },
): Promise<void> {
  // Identity linking is a trusted write. The function is executable only by
  // app_service; app_user must not be able to forge a consumed state and bind
  // an arbitrary provider identity to an arbitrary account.
  //
  // Idempotent: two completions racing on the same provider identity both try
  // to link. The loser's unique violation is not an error as long as the row
  // already points at the same user; otherwise it means the identity belongs to
  // somebody else and the caller gets the generic collapsed error.
  await tx.query('SAVEPOINT oauth_identity_link');
  try {
    await tx.query('SELECT oauth_link_identity($1, $2, $3, $4, $5, $6, $7, $8)', [
      input.userId,
      'github',
      input.providerUserId,
      input.login,
      createId('oid'),
      input.at,
      input.stateHash,
      input.at,
    ]);
    await tx.query('RELEASE SAVEPOINT oauth_identity_link');
  } catch (error) {
    // A failed statement aborts the transaction until it is rolled back to a
    // savepoint. Healing the idempotent same-user race must therefore happen
    // after this rollback, while all surrounding account/session work remains live.
    await tx.query('ROLLBACK TO SAVEPOINT oauth_identity_link');
    if (!isUniqueViolation(error)) {
      await tx.query('RELEASE SAVEPOINT oauth_identity_link');
      throw error;
    }
    const linked = await lookupOAuthIdentityService(tx, input.providerUserId);
    await tx.query('RELEASE SAVEPOINT oauth_identity_link');
    if (!linked || linked.userId !== input.userId) notFound();
  }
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
 * Two in-flight tokens for the same unknown address both see "no user" and both
 * insert. The loser used to surface a raw driver error naming the unique index,
 * which both leaked existence and burned the token unrecoverably. On retry the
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

/**
 * Creates an account and its mailbox proof in one statement.
 *
 * DEFINER and app_service-only. It is deliberately not gated on a recently
 * consumed OAuth state instead: state consumption is itself service-only and is
 * only evidence about a provider callback, not user-scoped authority to choose an
 * arbitrary mailbox. Keeping account creation service-only closes that distinction.
 */
/**
 * Adopts a resolved actor inside an already-open transaction.
 *
 * The magic-link completion opens its transaction before it knows whose account the
 * token belongs to, so the GUC starts empty. issue_session refuses to mint for anyone
 * other than the current actor — a guard two reviewers probed and found load-bearing —
 * so the transaction names the actor once the consume has resolved it, rather than the
 * guard being relaxed for app_service. Local to the transaction, so it cannot leak onto
 * a pooled connection.
 */
async function adoptActorTx(tx: PoolClient, userId: string): Promise<void> {
  await tx.query('SELECT set_config($1, $2, true)', ['app.user_id', userId]);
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

/**
 * Transfers an unproven account to somebody who has just proven its address.
 *
 * One trusted call so the effects cannot be applied partially: stamp the proof,
 * revoke every session established without it, make the existing password
 * unusable, and release the username claim so the new holder can onboard rather
 * than inherit the previous holder's handle.
 *
 * No session is exempt. The caller runs this before issuing its own, because
 * exempting a just-issued token lost a race to a squatter looping signIn.
 *
 * Residual, recorded in the wave notes: content the previous holder attached to
 * the account stays attached, and password sign-in for it then needs the reset
 * flow that is out of scope this wave.
 */
async function claimUnverifiedAccountTx(
  tx: PoolClient,
  userId: string,
  at: number,
  // Derived by the caller, before the transaction opens. Deriving it here ran scrypt on
  // an open connection with the transaction already begun — the very shape I removed
  // from signIn and reauthenticate in rounds 11 and 12, reintroduced in the fix for
  // something else. A reviewer caught it.
  deadPasswordHash: string,
): Promise<boolean> {
  const result = await tx.query<{ claim_unverified_account: boolean }>(
    'SELECT claim_unverified_account($1, $2, $3) AS claim_unverified_account',
    [userId, at, deadPasswordHash],
  );
  return result.rows[0]?.claim_unverified_account === true;
}


async function markReauthenticated(
  tx: PoolClient,
  sessionId: string,
  userId: string,
  _at: number,
): Promise<void> {
  await setActor(tx, userId);
  const updated = await tx.query<{ stamp_session_reauth_service: boolean }>(
    'SELECT stamp_session_reauth_service($1, $2)',
    [sessionId, userId],
  );
  if (updated.rows[0]?.stamp_session_reauth_service !== true) notFound();
}

async function finishReauth(
  tx: PoolClient,
  sessionId: string,
  user: User,
  redirectTo: string,
  at: number,
): Promise<AuthSessionResult> {
  const session = await lookupLiveSessionById(tx, sessionId, at);
  if (!session || session.userId !== user.id) notFound();
  await markReauthenticated(tx, session.id, user.id, at);
  return {
    token: '',
    refreshToken: '',
    user,
    isNewUser: false,
    redirectTo: sanitizeRedirect(redirectTo, config().authRedirectAllowlist),
  };
}

async function persistEmailRow(
  tx: PoolClient,
  toAddress: string,
  rawToken: string,
  kind: 'sign_in' | 'verify' = 'sign_in',
): Promise<{ id: string; subject: string; body: string }> {
  const { subject, body } = renderAuthMail(kind, config().appUrl, rawToken);
  const id = createId('eml');
  await tx.query(
    `INSERT INTO emails (id, to_address, subject, body, created_at, sent_at)
     VALUES (
       $1, $2, $3, $4,
       (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint,
       NULL
     )`,
    [id, toAddress, subject, body],
  );
  return { id, subject, body };
}

async function markEmailSent(ctx: PgContext, emailId: string): Promise<void> {
  await withService(ctx.servicePool, null, (tx) =>
    tx.query('SELECT mark_email_sent($1)', [emailId]),
  );
}

export async function beginGitHubOAuth(
  ctx: PgContext,
  input: { redirectTo?: string | null; reauthSessionToken?: string | null },
): Promise<{ state: string; authorizeUrl: string }> {
  const cfg = config();
  const redirectTo = sanitizeRedirect(input.redirectTo, cfg.authRedirectAllowlist);
  const state = randomToken('oas');
  const pkce = generatePkcePair();
  const createdAt = now();
  // State creation is a trusted write: it carries the PKCE verifier and the
  // reauth session binding, and the caller supplies the hash. Minting runs on
  // the service pool (0014) so an app_user cannot forge either.
  await withService(ctx.servicePool, null, async (tx) => {
    const { purpose, sessionId } = await resolveAuthPurpose(
      tx,
      input.reauthSessionToken,
      createdAt,
    );
    await tx.query('SELECT insert_oauth_state($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
      createId('ost'),
      hashToken(state),
      'github',
      purpose,
      sessionId,
      redirectTo,
      pkce.verifier,
      createdAt,
      createdAt + OAUTH_STATE_TTL_MS,
    ]);
  }).catch((error: unknown) => {
    if (isPrivilegeDenied(error)) throw new DomainError('NOT_FOUND', 'Not found');
    throw error;
  });
  const authorizeUrl = ctx.adapters.auth.github.authorizeUrl({
    state,
    redirectUri: `${cfg.appUrl}/auth/callback`,
    codeChallenge: pkce.challenge,
  });
  return { state, authorizeUrl };
}

/**
 * Moves an account off its synthetic address onto a provider-verified one.
 *
 * Returns false for every refusal the function makes (address taken, no longer a
 * placeholder, synthetic target), so callers treat "not adopted" as ordinary.
 */
async function adoptUserEmailTx(
  tx: PoolClient,
  userId: string,
  email: string,
  at: number,
): Promise<boolean> {
  const result = await tx.query<{ adopt_user_email: boolean }>(
    'SELECT adopt_user_email($1, $2, $3) AS adopt_user_email',
    [userId, email, at],
  );
  return result.rows[0]?.adopt_user_email === true;
}

export async function completeGitHubOAuth(
  ctx: PgContext,
  input: { state: string; code: string; ip?: string | null; userAgent?: string | null },
): Promise<AuthSessionResult> {
  const cfg = config();
  const stateHash = hashToken(input.state);
  const rawClaim = randomToken('ocl');
  const claim = await withService(ctx.servicePool, null, async (tx) => {
    const result = await tx.query('SELECT * FROM claim_oauth_state($1, $2)', [
      stateHash,
      rawClaim,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapOAuthClaim(row) : null;
  });
  if (!claim) notFound();

  if (claim.phase === 'pending') {
    let identity: GitHubOAuthIdentity;
    try {
      identity = normalizeGitHubOAuthIdentity(
        await exchangeGitHubCodeWithDeadline(ctx.adapters.auth.github, {
          code: input.code,
          redirectUri: `${cfg.appUrl}/auth/callback`,
          codeVerifier: claim.codeVerifier ?? '',
        }),
      );
      if (identity.email != null && isPlaceholderEmail(identity.email)) identity.email = null;
      if (identity.email != null) {
        if (!isTransportSafeEmail(identity.email)) {
          throw new DomainError('UNAUTHORIZED', 'Unauthorized');
        }
        identity.email = normalizeEmail(identity.email);
      }
    } catch (error) {
      try {
        await withService(ctx.servicePool, null, (tx) =>
          tx.query('SELECT release_oauth_state_claim($1, $2)', [stateHash, rawClaim]),
        );
      } catch {
        // The short database-time lease is the recovery path if release itself fails.
      }
      throw error;
    }

    // GitHub may accept its one-use code immediately before this process dies.
    // If identity staging never commits, the honest boundary is a new OAuth flow.
    const staged = await withService(ctx.servicePool, null, async (tx) => {
      const result = await tx.query<{ stage_oauth_identity: boolean }>(
        'SELECT stage_oauth_identity($1, $2, $3, $4, $5, $6) AS stage_oauth_identity',
        [
          stateHash,
          rawClaim,
          identity.providerUserId,
          identity.login,
          identity.email,
          identity.displayName,
        ],
      );
      return result.rows[0]?.stage_oauth_identity === true;
    });
    if (!staged) notFound();
  }

  const meta = { ip: input.ip ?? null, userAgent: input.userAgent ?? null };
  const completed = await withSignupRaceRetry(() =>
    withService(ctx.servicePool, null, async (tx) => {
      // This consume is the first write in the final local transaction. Any later
      // failure rolls it back together with account, identity, proof, and sessions.
      const consumed = await tx.query('SELECT * FROM consume_staged_oauth_state($1)', [stateHash]);
      const rawState = consumed.rows[0] as Record<string, unknown> | undefined;
      if (!rawState) notFound();
      const stateRow = mapStagedOAuthState(rawState);
      const identity = stateRow.identity;
      const at = stateRow.consumedAt;
      const redirectTo = sanitizeRedirect(stateRow.redirectTo, cfg.authRedirectAllowlist);

      if (stateRow.purpose === 'reauth') {
        if (!stateRow.sessionId) notFound();
        const session = await lookupLiveSessionById(tx, stateRow.sessionId, at);
        if (!session) notFound();
        const sessionUserRow = await lookupAuthUserById(tx, session.userId);
        if (!sessionUserRow) notFound();
        const existingIdentity = await lookupOAuthIdentity(tx, identity.providerUserId);
        const matchesSessionUser = existingIdentity
          ? existingIdentity.userId === sessionUserRow.id
          : identity.email != null &&
            emailsEqual(identity.email, sessionUserRow.email) &&
            sessionUserRow.emailVerifiedAt != null;
        if (!matchesSessionUser) notFound();

        const adopted =
          identity.email != null && isPlaceholderEmail(sessionUserRow.email)
            ? await adoptUserEmailTx(tx, sessionUserRow.id, identity.email, at)
            : false;
        const durableUser = adopted
          ? await lookupAuthUserById(tx, sessionUserRow.id)
          : sessionUserRow;
        if (!durableUser) notFound();
        const finished = await finishReauth(tx, session.id, durableUser, redirectTo, at);
        if (!existingIdentity) {
          await linkOAuthIdentityTx(tx, {
            userId: durableUser.id,
            providerUserId: identity.providerUserId,
            login: identity.login,
            stateHash,
            at,
          });
        }
        return { result: finished, userId: durableUser.id, grant: false };
      }

      const resolvedEmail = normalizeEmail(
        identity.email ?? placeholderEmailFor(identity.providerUserId),
      );
      const existingIdentity = await lookupOAuthIdentity(tx, identity.providerUserId);
      let user: User | null = existingIdentity
        ? await lookupAuthUserById(tx, existingIdentity.userId)
        : null;
      if (existingIdentity && !user) notFound();
      let needsIdentityLink = !existingIdentity;
      let isNewUser = false;

      if (!user && !existingIdentity) {
        const candidate = await lookupAuthUserByEmailCi(tx, resolvedEmail);
        const carriesRecoveryProof = identity.email == null;
        if (candidate && !carriesRecoveryProof && candidate.emailVerifiedAt == null) notFound();
        user = candidate;
      }

      if (user) {
        if (identity.email != null && isPlaceholderEmail(user.email)) {
          await adoptUserEmailTx(tx, user.id, resolvedEmail, at);
          user = (await lookupAuthUserById(tx, user.id)) ?? user;
        }
        await adoptActorTx(tx, user.id);
        if (needsIdentityLink) {
          await linkOAuthIdentityTx(tx, {
            userId: user.id,
            providerUserId: identity.providerUserId,
            login: identity.login,
            stateHash,
            at,
          });
        }
        if (identity.email != null && emailsEqual(identity.email, user.email)) {
          await markEmailVerifiedTx(tx, user.id, at);
          user = (await lookupAuthUserById(tx, user.id)) ?? user;
        }
      } else {
        const created = newUnclaimedUser({
          email: resolvedEmail,
          displayName: identity.displayName,
        });
        const verifiedAt = identity.email != null ? at : null;
        await insertUnclaimedUserTx(tx, created, verifiedAt);
        await adoptActorTx(tx, created.id);
        await linkOAuthIdentityTx(tx, {
          userId: created.id,
          providerUserId: identity.providerUserId,
          login: identity.login,
          stateHash,
          at,
        });
        user = await lookupAuthUserById(tx, created.id);
        if (!user) notFound();
        isNewUser = true;
        needsIdentityLink = false;
      }

      const issued = await issueSessionTx(tx, user.id, meta, at);
      return {
        result: {
          token: issued.token,
          refreshToken: issued.refreshToken,
          user,
          isNewUser,
          redirectTo,
        },
        userId: user.id,
        grant: true,
      };
    }),
  );

  if (completed.grant) {
    try {
      await grantPersonalFree(ctx, completed.userId);
    } catch {
      // The idempotent entitlement heals on a later sign-in; auth already committed.
    }
  }
  return completed.result;
}

async function resolveSupabaseIdentity(
  ctx: PgContext,
  identity: SupabaseVerifiedIdentity,
): Promise<{ user: User; isNewUser: boolean; decidedAt: number }> {
  const userId = identityAppUserId(identity);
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
      if (identity.provider === 'clerk') {
        // Held to commit: a Clerk deletion either committed first (refused here) or waits for this
        // account and then ends its sessions. Covers sessionless (MCP) resolution too.
        await tx.query('SELECT claim_external_user($1, $2)', ['clerk', identity.subject]).catch((error: unknown) => {
          if ((error as { code?: unknown })?.code === '28000') {
            throw new DomainError('UNAUTHORIZED', 'The Clerk user has ended');
          }
          throw error;
        });
      }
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
        if (!user) throw new DomainError('INVALID_STATE', 'Supabase account was not persisted');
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

export async function resolveSupabaseActor(
  ctx: PgContext,
  identity: SupabaseVerifiedIdentity,
): Promise<User> {
  return (await resolveSupabaseIdentity(ctx, identity)).user;
}

export async function completeSupabaseSignIn(
  ctx: PgContext,
  input: {
    identity: SupabaseVerifiedIdentity;
    ip?: string | null;
    userAgent?: string | null;
    /** Trusted caller only: provider password update and identity verification succeeded. */
    passwordRecovery?: true;
  },
): Promise<AuthSessionResult> {
  requireExternalSession(input.identity);
  if (input.identity.provider === 'clerk') {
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
  }
  const resolved = await resolveSupabaseIdentity(ctx, input.identity);
  const issued = await withService(ctx.servicePool, resolved.user.id, async (tx) => {
    if (input.passwordRecovery === true) {
      await tx.query('SELECT invalidate_sessions_after_password_recovery($1)', [resolved.user.id]);
    }
    const clerk = input.identity.provider === 'clerk';
    // Before issue_session's user lock: same order as revoke_external_sessions (key, then user).
    if (clerk) {
      await tx.query('SELECT claim_external_session($1, $2, $3)', [
        'clerk',
        input.identity.externalSessionId,
        input.identity.subject,
      ]);
    }
    const session = await issueSessionTx(tx, resolved.user.id, {
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    }, resolved.decidedAt);
    if (clerk) {
      await tx.query('SELECT link_external_session($1, $2, $3, $4)', [
        session.session.id,
        'clerk',
        input.identity.externalSessionId,
        input.identity.subject,
      ]);
    }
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
    redirectTo: resolved.user.usernameClaimedAt == null ? '/auth/onboarding' : '/app',
  };
}

export async function beginMagicLink(
  ctx: PgContext,
  input: { email: string; redirectTo?: string | null; reauthSessionToken?: string | null },
): Promise<{ requested: true }> {
  const cfg = config();
  const email = normalizeEmail(input.email);
  const redirectTo = sanitizeRedirect(input.redirectTo, cfg.authRedirectAllowlist);
  const createdAt = now();
  const raw = randomToken('mlt');
  // Both refusals return the uniform shape rather than an error: this method
  // must not distinguish addresses. A NUL byte previously reached Postgres and
  // surfaced a raw 22021 to the caller, which is exactly the oracle the uniform
  // response exists to prevent.
  if (!isTransportSafeEmail(email)) return { requested: true };
  // Synthetic provider addresses are guessable and must not be sign-in-able,
  // or an attacker squats one and wedges the victim's provider sign-in.
  if (isPlaceholderEmail(email)) return { requested: true };
  // Token minting and the outbound email row are trusted writes (0014): the
  // caller chooses the token hash, and the rendered body carries the raw token.
  const delivered = await withService(ctx.servicePool, null, async (tx) => {
    const { purpose, sessionId } = await resolveAuthPurpose(
      tx,
      input.reauthSessionToken,
      createdAt,
    );
    if (purpose === 'reauth' && sessionId) {
      const session = await lookupLiveSessionById(tx, sessionId, createdAt);
      const sessionUserRow = session ? await lookupAuthUserById(tx, session.userId) : null;
      // Step-up by email requires an address whose control has already been
      // proven, because completion enforces the same rule. Minting anyway sent a
      // real link to a real inbox that could only ever 404 on redemption.
      if (
        !sessionUserRow ||
        !emailsEqual(sessionUserRow.email, email) ||
        sessionUserRow.emailVerifiedAt == null
      ) {
        return null;
      }
    }
    const existing = await lookupAuthUserByEmailCi(tx, email);
    await tx.query('SELECT insert_magic_link_token($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
      createId('mlt'),
      email,
      existing?.id ?? null,
      purpose,
      sessionId,
      redirectTo,
      hashToken(raw),
      createdAt,
      createdAt + MAGIC_LINK_TTL_MS,
    ]);
    return persistEmailRow(tx, email, raw);
  }).catch((error: unknown) => {
    if (isPrivilegeDenied(error)) return null;
    throw error;
  });
  if (delivered) {
    // Swallowed deliberately: this method returns one shape for every address, and
    // an escaping transport error makes the attempt observable. The token row is
    // already committed, so a retry mints a fresh one.
    try {
      await ctx.adapters.auth.email.deliver({
        toAddress: email,
        subject: delivered.subject,
        body: delivered.body,
      });
      await markEmailSent(ctx, delivered.id);
    } catch {
      // Intentionally ignored; see above.
    }
  }
  return { requested: true };
}

export async function completeMagicLink(
  ctx: PgContext,
  input: { token: string; ip?: string | null; userAgent?: string | null },
): Promise<AuthSessionResult> {
  const at = now();
  const meta = { ip: input.ip ?? null, userAgent: input.userAgent ?? null };
  // Derived up front so no key derivation happens on an open connection. Unconditional
  // because the alternative is deriving it after the consume, inside the transaction.
  const deadPasswordHash = hashPassword(randomToken('pw'));
  // Consume, transfer, create, and issue share one transaction, on the trusted pool.
  //
  // They used to be two: consume as app_user, then claim as app_service. A reviewer
  // confirmed the consequence — if the claim failed or timed out, the link was already
  // burned and the account was still untransferred, so the previous holder stayed
  // signed in and the error surfaced as a driver message. Recoverable with a fresh
  // link, but there is no reason to leave a seam here when 0018 already grants the
  // consume to app_service for the verification path.
  const consumedRow = await withService(ctx.servicePool, null, async (tx) => {
    const result = await tx.query('SELECT * FROM consume_magic_link_token($1, $2)', [
      hashToken(input.token),
      at,
    ]);
    const consumed = result.rows[0] as Record<string, unknown> | undefined;
    const mapped = consumed ? mapMagicLink(consumed) : null;
    if (!mapped) return null;
    // A verification token must never redeem as a sign-in: that path transfers the
    // claim, which is the exact outcome verification exists to avoid. Thrown inside
    // the transaction so the consume rolls back and the holder can still redeem it
    // at the right endpoint.
    if (mapped.purpose === 'verify') notFound();
    if (mapped.purpose === 'reauth') {
      // Stepping up happens here rather than in a second transaction. A reviewer held a
      // lock on sessions and showed what the seam cost: the consume committed, the stamp
      // timed out, and the user was left signed in, not stepped up, and holding a spent
      // link. Rolling the consume back does not save the step-up, but it does let them
      // click the same link again.
      //
      // Stamping is a trusted write (0014) — app_user must not satisfy the membership
      // gate by updating its own session row — and this transaction is app_service.
      if (!mapped.sessionId) notFound();
      const stepUpUser = await lookupAuthUserByEmailCi(tx, mapped.email);
      // Same rule as every other address-to-account decision: an address only identifies
      // an account once control of the mailbox has been proven.
      if (!stepUpUser || stepUpUser.emailVerifiedAt == null) notFound();
      const finished = await finishReauth(
        tx,
        mapped.sessionId,
        stepUpUser,
        sanitizeRedirect(mapped.redirectTo, config().authRedirectAllowlist),
        at,
      );
      return { row: mapped, reauth: finished };
    }
    // Defense in depth against a token minted before the reservation existed.
    if (isPlaceholderEmail(mapped.email)) notFound();
    const email = normalizeEmail(mapped.email);
    // Before the lookup, not inside the insert. insert_unclaimed_user takes this key
    // itself, which serializes the writes — but both tabs had already read "no user" by
    // then, so the loser woke up and hit a raw 23505 on users_email_idx with the address
    // in the DETAIL line. A reviewer reproduced it by holding the key while two first-time
    // links were redeemed. Deciding whether the address is free while holding the key that
    // guards it turns that race into an ordinary wait.
    await tx.query('SELECT lock_email_key($1)', [email]);
    const existing = await lookupAuthUserByEmailCi(tx, email);
    // Order is load-bearing. Redeeming a token delivered to this address proves
    // control of it, and that proof outranks an unproven claim on the same address;
    // leaving the previous holder's password and sessions live would make the takeover
    // mutual rather than closing it. The transfer runs before this request has a
    // session, because it revokes every session with no exemption.
    const transferred = existing
      ? await claimUnverifiedAccountTx(tx, existing.id, mapped.consumedAt, deadPasswordHash)
      : false;

    // Consume, transfer, create, and issue now share this one transaction. Splitting
    // them was the single cause behind four separate reports: a lock timeout or a
    // failure after the consume left the token spent with no account, or the account
    // transferred with nobody signed in, or an earlier honest click refused by the
    // transfer fence after it had already burned its own link. Each was reproduced.
    if (existing) {
      // Re-read: the transfer changes four fields, and returning the pre-transfer row
      // reported a stale username while the row itself was correct.
      const user = transferred ? ((await lookupAuthUserById(tx, existing.id)) ?? existing) : existing;
      await adoptActorTx(tx, existing.id);
      const issued = await issueSessionTx(tx, existing.id, meta, mapped.consumedAt);
      return { row: mapped, reauth: null, issued, user, isNewUser: false };
    }
    // Created already proven: redeeming a token delivered to this address is the proof.
    // Inserting unproven and stamping afterwards left a window where the row existed
    // with no claim on its own address.
    const local = email.split('@')[0] ?? 'member';
    const created = newUnclaimedUser({ email, displayName: local });
    await insertUnclaimedUserTx(tx, created, mapped.consumedAt);
    const durableUser = await lookupAuthUserById(tx, created.id);
    if (!durableUser) notFound();
    await adoptActorTx(tx, created.id);
    const issued = await issueSessionTx(tx, created.id, meta, mapped.consumedAt);
    return {
      row: mapped,
      reauth: null,
      issued,
      user: durableUser,
      isNewUser: true,
    };
  });
  if (!consumedRow) notFound();
  const row = consumedRow.row;

  const redirectTo = sanitizeRedirect(row.redirectTo, config().authRedirectAllowlist);

  if (consumedRow.reauth) return consumedRow.reauth;

  // A verification token must never redeem as a sign-in: that path transfers the
  // claim, which is the exact outcome verification exists to avoid.
  if (row.purpose === 'verify') notFound();
  // Defense in depth against a token minted before the reservation existed.
  if (isPlaceholderEmail(row.email)) notFound();

  // Narrowing, not a check on real state: the reauth arm above returns, so a sign-in
  // token always carries the session this transaction minted.
  if (!consumedRow.issued || !consumedRow.user) notFound();
  const completed = {
    issued: consumedRow.issued,
    user: consumedRow.user,
    isNewUser: consumedRow.isNewUser === true,
  };

  // Not fatal, for the reason spelled out on the OAuth completion: everything this
  // request came for is already committed, and the grant heals on the next sign-in.
  try {
    await grantPersonalFree(ctx, completed.user.id);
  } catch {
    // Intentionally ignored; see completeGitHubOAuth.
  }
  return {
    token: completed.issued.token,
    refreshToken: completed.issued.refreshToken,
    user: completed.user,
    isNewUser: completed.isNewUser,
    redirectTo,
  };
}

export async function claimUsername(
  ctx: PgContext,
  sessionToken: string,
  username: string,
): Promise<User> {
  // See the in-memory twin: bound to a live session because a bare userId let the
  // previous holder reclaim the handle immediately after a transfer.
  const at = now();
  const session = await withActor(ctx.pool, null, (tx) =>
    lookupLiveSessionByToken(tx, sessionToken, at),
  );
  // See the in-memory twin: UNAUTHORIZED matches the other session-gated methods.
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

export async function requestEmailVerification(
  ctx: PgContext,
  sessionToken: string,
): Promise<{ requested: true }> {
  const at = now();
  const raw = randomToken('mlt');
  // Minting is a trusted write (0014) and the outbound row carries the raw token,
  // so both happen on the service pool.
  const delivered = await withService(ctx.servicePool, null, async (tx) => {
    const session = await lookupLiveSessionByToken(tx, sessionToken, at);
    const user = session ? await lookupAuthUserById(tx, session.userId) : null;
    // Uniform response for a dead session and for an address already proven: this
    // method must not report whether either is the case.
    if (!session || !user || user.emailVerifiedAt != null) return null;
    if (!isTransportSafeEmail(user.email) || isPlaceholderEmail(user.email)) return null;
    await tx.query('SELECT insert_magic_link_token($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
      createId('mlt'),
      user.email,
      user.id,
      'verify',
      // Recorded for audit only; completion matches on the account rather than this
      // id, so a second signed-in device can redeem. The account check is what makes
      // completion proof of mailbox control *and* of already holding the account.
      session.id,
      '',
      hashToken(raw),
      at,
      at + MAGIC_LINK_TTL_MS,
    ]);
    const rendered = await persistEmailRow(tx, user.email, raw, 'verify');
    return { ...rendered, toAddress: user.email };
  });
  if (delivered) {
    try {
      await ctx.adapters.auth.email.deliver({
        toAddress: delivered.toAddress,
        subject: delivered.subject,
        body: delivered.body,
      });
      await markEmailSent(ctx, delivered.id);
    } catch {
      // Swallowed for the same reason as beginMagicLink: one shape for every call.
    }
  }
  return { requested: true };
}

export async function completeEmailVerification(
  ctx: PgContext,
  input: { token: string; sessionToken: string },
): Promise<User> {
  const at = now();
  // One transaction on the trusted pool: consume, validate the binding, stamp.
  //
  // It used to consume under app_user and stamp in a second transaction. A wrong
  // account rolled the consume back correctly, but a failed stamp burned the link
  // and left the account unproven, and the pin covering it used a fresh token so
  // it never noticed. 0019 grants the consume DEFINER to app_service for this.
  return withService(ctx.servicePool, null, async (tx) => {
    const result = await tx.query('SELECT * FROM consume_magic_link_token($1, $2)', [
      hashToken(input.token),
      at,
    ]);
    const consumed = result.rows[0] as Record<string, unknown> | undefined;
    const row = consumed ? mapMagicLink(consumed) : null;
    if (!row || row.purpose !== 'verify' || !row.userId) notFound();
    const session = await lookupLiveSessionByToken(tx, input.sessionToken, at);
    // The redeemer must already hold the account the link was minted for.
    //
    // Proof of the mailbox alone cannot be enough: an attacker who registered
    // somebody else's address would otherwise need only one click from that person
    // to turn the squat into a proven account able to capture their provider
    // sign-in. Requiring both means one party demonstrated the mailbox and already
    // held the account, which is exactly the claim being recorded.
    //
    // Matched on the account, not on the originating session id. Session identity
    // buys nothing here — an attacker holding any session for this account has
    // already won — and requiring it would refuse the ordinary case of opening the
    // link on a second signed-in device.
    if (!session || session.userId !== row.userId) notFound();
    const user = await lookupAuthUserById(tx, row.userId);
    if (!user || !emailsEqual(user.email, row.email)) notFound();
    // Already proven: idempotent, and a second click must not look like a failure.
    if (user.emailVerifiedAt != null) return user;
    await tx.query('SELECT mark_email_verified($1, $2)', [user.id, at]);
    const durableUser = await lookupAuthUserById(tx, user.id);
    if (!durableUser) notFound();
    return durableUser;
  });
}
