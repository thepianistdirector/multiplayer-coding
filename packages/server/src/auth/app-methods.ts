import { insertChannelHistoryMember, removeChannelHistoryMember } from '../channel-history-file-state.js';
import { withTaskPublicationWrite } from '../task-publication-file-persistence.js';
import { loadConfig } from '@multiplayer/config';
import {
  assertExternalBuilderQuota,
  DomainError,
  grantFromPlan,
  isActiveBuilderRole,
  isReservedUsername,
  isValidUsername,
  numericEntitlement,
  normalizeUsername,
  type ProjectRole,
} from '@multiplayer/domain';
import { hashPassword, verifyPassword, type MultiplayerApp } from '../app.js';
import { createId, now } from '../ids.js';
import {
  publicUser,
  type BuilderAccessRequest,
  type EmailRecord,
  type JoinRequest,
  type ProjectInvite,
  type ProjectJoinLinkRecord,
  type ProjectMember,
  type Session,
  type StoredUser,
  type User,
} from '../models.js';
import type { AuthSessionResult, ProjectJoinLinkSummary, SessionSummary } from '../query-types.js';
import {
  emailsEqual,
  INVITE_TTL_MS,
  isPlaceholderEmail,
  isTransportSafeEmail,
  JOIN_LINK_TTL_MS,
  MAGIC_LINK_TTL_MS,
  normalizeEmail,
  OAUTH_CLAIM_LEASE_MS,
  OAUTH_COMPLETION_TTL_MS,
  OAUTH_STATE_TTL_MS,
  REAUTH_WINDOW_MS,
  REFRESH_REUSE_GRACE_MS,
  REFRESH_TTL_MS,
  renderAuthMail,
  SESSION_TTL_MS,
} from './constants.js';
import { reauthRequiredError } from './errors.js';
import { sanitizeRedirect } from './redirects.js';
import { generatePkcePair, hashToken, placeholderEmailFor, randomToken } from './tokens.js';
import {
  exchangeGitHubCodeWithDeadline,
  normalizeGitHubOAuthIdentity,
  type GitHubOAuthIdentity,
} from './providers.js';
import { type SupabaseVerifiedIdentity } from './supabase-provider.js';
import { externalRevocationTarget, identityAppUserId, pendingUsernameSuffix, requireExternalSession } from './clerk-provider.js';
import { defaultBio } from '../default-bio.js';

let unknownUserPasswordHash: string | undefined;

function dummyPasswordHash(): string {
  unknownUserPasswordHash ??= hashPassword('__multiplayer_unknown_user__');
  return unknownUserPasswordHash;
}

function config() {
  return loadConfig();
}

function requireUser(app: MultiplayerApp, userId: string): StoredUser {
  const user = app.db.users.find((item) => item.id === userId);
  if (!user) throw new DomainError('NOT_FOUND', 'User not found');
  return user;
}

function requireProject(app: MultiplayerApp, projectId: string) {
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
  return project;
}

function notify(app: MultiplayerApp, userId: string, title: string, body: string): void {
  if (!userId) return;
  app.db.notifications.push({
    id: createId('ntf'),
    userId,
    title,
    body,
    read: false,
    createdAt: now(),
  });
}

function notifyMaintainers(app: MultiplayerApp, projectId: string, body: string): void {
  for (const member of app.db.projectMembers.filter(
    (item) => item.projectId === projectId && ['OWNER', 'ADMIN', 'MAINTAINER'].includes(item.role),
  )) {
    notify(app, member.userId, 'Project update', body);
  }
}

function liveSession(app: MultiplayerApp, token: string): Session {
  const session = findLiveSession(app, token);
  if (!session) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  return session;
}

function findLiveSession(app: MultiplayerApp, token: string): Session | undefined {
  const tokenHash = hashToken(token);
  return app.db.sessions.find(
    (item) => item.token === tokenHash && item.revokedAt == null && item.expiresAt > now(),
  );
}

function isLiveInvite(
  invite: Pick<ProjectInvite, 'revokedAt' | 'acceptedAt' | 'expiresAt' | 'createdAt'>,
  at = now(),
): boolean {
  if (invite.revokedAt != null) return false;
  if (invite.acceptedAt != null) return false;
  const expiresAt = invite.expiresAt ?? invite.createdAt + INVITE_TTL_MS;
  return expiresAt > at;
}

function terminalizePendingJoinRequest(
  app: MultiplayerApp,
  projectId: string,
  userId: string,
  decidedByUserId: string,
): void {
  const pending = app.db.joinRequests.find(
    (request) =>
      request.projectId === projectId && request.userId === userId && request.status === 'PENDING',
  );
  if (!pending) return;
  pending.status = 'APPROVED';
  pending.decidedAt = now();
  pending.decidedByUserId = decidedByUserId;
}

export function requestBuilderAccessTransition(
  app: MultiplayerApp,
  userId: string,
  projectId: string,
): BuilderAccessRequest | undefined {
  const project = requireProject(app, projectId);
  if (project.archivedAt != null || project.status !== 'ACTIVE') {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  const member = app.db.projectMembers.find(
    (item) => item.projectId === projectId && item.userId === userId,
  );
  if (!member) throw new DomainError('NOT_FOUND', 'Not found');
  if (isActiveBuilderRole(member.role)) return undefined;
  const pending = app.db.builderAccessRequests.find(
    (request) =>
      request.projectId === projectId && request.userId === userId && request.status === 'PENDING',
  );
  if (pending) return pending;
  const createdAt = now();
  const request: BuilderAccessRequest = {
    id: createId('bar'),
    projectId,
    userId,
    status: 'PENDING',
    version: 1,
    createdAt,
    decidedAt: null,
    decidedByUserId: null,
  };
  app.db.builderAccessRequests.push(request);
  const displayName = requireUser(app, userId).displayName;
  for (const maintainer of app.db.projectMembers.filter(
    (item) => item.projectId === projectId && ['OWNER', 'ADMIN', 'MAINTAINER'].includes(item.role),
  )) {
    app.db.notifications.push({
      id: `ntf_builder_request:${request.id}:${request.version}:${maintainer.userId}`,
      userId: maintainer.userId,
      title: 'Project update',
      body: `${displayName} requested Builder access`,
      read: false,
      createdAt,
    });
  }
  return request;
}

export function completeBuilderAccessTransition(
  app: MultiplayerApp,
  actorId: string,
  projectId: string,
  userId: string,
): BuilderAccessRequest {
  const decidedAt = now();
  let request = app.db.builderAccessRequests.find(
    (item) =>
      item.projectId === projectId && item.userId === userId && item.status === 'PENDING',
  );
  if (request) {
    request.status = 'APPROVED';
    request.version += 1;
    request.decidedAt = decidedAt;
    request.decidedByUserId = actorId;
  } else {
    request = {
      id: createId('bar'),
      projectId,
      userId,
      status: 'APPROVED',
      version: 1,
      createdAt: decidedAt,
      decidedAt,
      decidedByUserId: actorId,
    };
    app.db.builderAccessRequests.push(request);
  }
  const project = requireProject(app, projectId);
  app.db.notifications.push({
    id: `ntf_builder_grant:${request.id}:${request.version}:${userId}`,
    userId,
    title: 'Builder access granted',
    body: `You can now pledge work on ${project.name}.`,
    read: false,
    createdAt: decidedAt,
  });
  return request;
}

function isLiveJoinLink(link: ProjectJoinLinkRecord, at = now()): boolean {
  return link.revokedAt == null && link.expiresAt > at;
}

function issueSession(
  app: MultiplayerApp,
  userId: string,
  meta?: { ip?: string | null; userAgent?: string | null },
): { token: string; refreshToken: string; session: Session } {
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
  app.db.sessions.push(session);
  app.db.refreshTokens.push({
    id: createId('rft'),
    sessionId: session.id,
    tokenHash: hashToken(refreshToken),
    createdAt,
    expiresAt: createdAt + REFRESH_TTL_MS,
    consumedAt: null,
  });
  return { token, refreshToken, session };
}

function revokeSessionFamily(app: MultiplayerApp, session: Session, at = now()): void {
  session.revokedAt = at;
  for (const refresh of app.db.refreshTokens.filter((item) => item.sessionId === session.id)) {
    refresh.consumedAt ??= at;
  }
}

function createUnclaimedUser(
  app: MultiplayerApp,
  input: { email: string; displayName: string; id?: string; emailVerifiedAt?: number | null },
): StoredUser {
  const id = input.id ?? createId('usr');
  const username = `pending-${pendingUsernameSuffix(id)}`;
  const createdAt = now();
  const user: StoredUser = {
    id,
    email: input.email.toLowerCase(),
    username,
    displayName: input.displayName,
    passwordHash: hashPassword(randomToken('pw')),
    bio: defaultBio(input.displayName),
    locale: 'en',
    isPlatformAdmin: false,
    // Present and false, matching newUnclaimedUser on Postgres. Omitted, it read as
    // undefined here and false there for the same contract call.
    isJamHost: false,
    createdAt,
    usernameClaimedAt: null,
    emailVerifiedAt: input.emailVerifiedAt ?? null,
  };
  app.db.users.push(user);
  app.db.grants.push(
    ...grantFromPlan({
      id: createId('grn'),
      source: 'personal_plan',
      planKey: 'personal_free',
      subjectType: 'user',
      subjectId: id,
      startsAt: 0,
      expiresAt: null,
    }),
  );
  return user;
}

/**
 * The one rule every "this address means this account" decision goes through.
 *
 * An address only identifies an account once somebody has proven control of the
 * mailbox. Nothing verifies an address at creation time, so an unproven row is
 * indistinguishable from an address somebody registered in order to intercept
 * its owner — and each arm that resolved an address on its own re-opened that
 * hole after the previous one was closed (OAuth sign-in, then OAuth reauth, then
 * magic-link completion). One helper, used by all of them.
 *
 * `carriesProof` is for the magic-link arm: the caller just demonstrated control
 * of the mailbox, which outranks an unproven claim on it. That case is resolved
 * by claimUnverifiedAccount, not refused.
 */
function resolveByEmail(
  app: MultiplayerApp,
  email: string,
  options: { carriesProof: boolean },
): StoredUser | undefined {
  const candidate = app.db.users.find((item) => emailsEqual(item.email, email));
  if (!candidate) return undefined;
  if (candidate.emailVerifiedAt != null || options.carriesProof) return candidate;
  throw new DomainError('NOT_FOUND', 'Not found');
}

/**
 * Takes an unproven account over, on behalf of somebody who has just proven
 * control of its address.
 *
 * The account keeps its data, but every credential established without proof is
 * neutralized: sessions revoked, password made unusable. Otherwise the proof
 * holder and whoever registered the address both end up inside one account —
 * which is the takeover, merely shared.
 *
 * Residual, documented in the wave notes: content the previous holder attached
 * to the account stays attached, and password sign-in for that account needs the
 * reset flow that is not in this wave.
 */
function claimUnverifiedAccount(app: MultiplayerApp, user: StoredUser, at: number): boolean {
  if (user.emailVerifiedAt != null) return false;
  for (const session of app.db.sessions) {
    if (session.userId === user.id && session.revokedAt == null) {
      // Through revokeSessionFamily, so the refresh rows hanging off each session are
      // retired with it. Setting revokedAt alone left them unconsumed here while
      // Postgres marked them consumed at the transfer — both backends refused the token,
      // but only one could say afterwards when it stopped being valid.
      revokeSessionFamily(app, session, at);
    }
  }
  user.passwordHash = hashPassword(randomToken('pw'));
  user.emailVerifiedAt = at;
  // The claim is released; the handle is not. Clearing usernameClaimedAt is what lets
  // the mailbox owner rename — that was round 9's actual fix. Renaming the row to
  // pending-* on top of it freed the old handle, so the party who had just been signed
  // out could register it again on a fresh account before the owner chose, which a
  // reviewer demonstrated. Keeping the string parks the handle on the account that now
  // owns it.
  user.usernameClaimedAt = null;
  // The profile text goes with the credentials. getPublicProfile serves displayName and
  // bio verbatim, and this wave ships no way to edit either, so the mailbox owner
  // inherited whatever the previous holder had written under their address — including,
  // in the case a reviewer put to me, text chosen to be read by whoever recovered the
  // account. Derived from the handle rather than the address, because the bio is public.
  user.displayName = user.username;
  user.bio = defaultBio(user.username);
  // Provider identities are credentials too, and this is the one place that retires
  // credentials. Leaving them attached meant the party who was just removed could sign
  // straight back in through GitHub, because identity resolution runs before any
  // address check. See 0021 for the Postgres twin and for why the state is not
  // reachable through the contract today.
  app.db.oauthIdentities = app.db.oauthIdentities.filter((item) => item.userId !== user.id);
  return true;
}

function resolveAuthPurpose(
  app: MultiplayerApp,
  reauthSessionToken?: string | null,
): { purpose: 'sign_in' | 'reauth'; sessionId: string | null } {
  if (!reauthSessionToken) return { purpose: 'sign_in', sessionId: null };
  const session = findLiveSession(app, reauthSessionToken);
  if (!session) return { purpose: 'sign_in', sessionId: null };
  return { purpose: 'reauth', sessionId: session.id };
}

function finishReauth(
  app: MultiplayerApp,
  sessionId: string,
  user: StoredUser,
  redirectTo: string,
): AuthSessionResult {
  const session = app.db.sessions.find((item) => item.id === sessionId);
  if (
    !session ||
    session.userId !== user.id ||
    session.revokedAt != null ||
    session.expiresAt <= now()
  ) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  session.reauthenticatedAt = now();
  return {
    token: '',
    refreshToken: '',
    user: publicUser(user),
    isNewUser: false,
    redirectTo: sanitizeRedirect(redirectTo, config().authRedirectAllowlist),
  };
}

async function persistEmail(
  app: MultiplayerApp,
  toAddress: string,
  rawToken: string,
  kind: 'sign_in' | 'verify' = 'sign_in',
): Promise<void> {
  const { subject, body } = renderAuthMail(kind, config().appUrl, rawToken);
  const createdAt = now();
  const email: EmailRecord = {
    id: createId('eml'),
    toAddress,
    subject,
    body,
    createdAt,
    sentAt: null,
  };
  app.db.emails.push(email);
  // A transport failure must not change the shape of the response: beginMagicLink
  // is specified to return the same thing for every address, and letting an
  // adapter error escape makes "the mail attempt failed" observable. The token is
  // already persisted, so a retry mints a fresh one and succeeds.
  try {
    await app.adapters.auth.email.deliver({ toAddress, subject, body });
    email.sentAt = now();
  } catch {
    // Intentionally swallowed; see above.
  }
}

export async function signIn(
  app: MultiplayerApp,
  email: string,
  password: string,
): Promise<{ token: string; refreshToken: string; user: User }> {
  // Case-insensitive, matching storage (canonical lower(email)) and the
  // magic-link/OAuth lookups. Exact matching here rejected the very address the
  // account was registered with.
  const user = app.db.users.find((item) => emailsEqual(item.email, email));
  const ok = verifyPassword(password, user?.passwordHash ?? dummyPasswordHash());
  if (!user || !ok) {
    throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
  }
  const issued = issueSession(app, user.id);
  return { token: issued.token, refreshToken: issued.refreshToken, user: publicUser(user) };
}

export async function sessionUser(app: MultiplayerApp, token: string | null): Promise<User | null> {
  if (!token) return null;
  const session = findLiveSession(app, token);
  if (!session) return null;
  const at = now();
  if (session.lastUsedAt == null || at - session.lastUsedAt >= 60_000) {
    session.lastUsedAt = at;
  }
  const row = app.db.users.find((item) => item.id === session.userId);
  return row ? publicUser(row) : null;
}

function assertExternalSessionLive(app: MultiplayerApp, identity: SupabaseVerifiedIdentity): void {
  if (identity.provider !== 'clerk') return;
  const ended = app.db.externalSessionEnds.some(
    (end) =>
      end.provider === 'clerk' &&
      ((end.kind === 'session' && end.externalId === identity.externalSessionId) ||
        (end.kind === 'user' && end.externalId === identity.subject)),
  );
  if (ended) throw new DomainError('UNAUTHORIZED', 'The Clerk session has ended');
}

export async function completeSupabaseSignIn(
  app: MultiplayerApp,
  input: {
    identity: SupabaseVerifiedIdentity;
    ip?: string | null;
    userAgent?: string | null;
    /** Trusted caller only: provider password update and identity verification succeeded. */
    passwordRecovery?: true;
  },
): Promise<AuthSessionResult> {
  requireExternalSession(input.identity);
  // Before anything is created (an ended Clerk user must not reserve an account or its email), and
  // again after the last await, right before the synchronous issuance.
  assertExternalSessionLive(app, input.identity);
  const wasPresent = app.db.users.some((item) => item.id === identityAppUserId(input.identity));
  const user = await resolveSupabaseActor(app, input.identity);
  assertExternalSessionLive(app, input.identity);
  const issued = issueSession(app, user.id, {
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
  if (input.identity.provider === 'clerk') {
    issued.session.externalSession = { provider: 'clerk', id: input.identity.externalSessionId! };
  }
  if (input.passwordRecovery === true) {
    // No await between creating the replacement and retiring every previous family.
    // Invalid identities fail before this point and leave existing sessions intact.
    const revokedAt = now();
    for (const session of app.db.sessions) {
      if (session.userId === user.id && session.id !== issued.session.id) {
        revokeSessionFamily(app, session, revokedAt);
      }
    }
  }
  return {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user,
    isNewUser: !wasPresent,
    redirectTo: user.usernameClaimedAt == null ? '/auth/onboarding' : '/app',
  };
}

export async function resolveSupabaseActor(
  app: MultiplayerApp,
  identity: SupabaseVerifiedIdentity,
): Promise<User> {
  const userId = identityAppUserId(identity);
  const email = normalizeEmail(identity.email);
  if (!isTransportSafeEmail(email) || !Number.isFinite(identity.verifiedAt)) {
    throw new DomainError('UNAUTHORIZED', 'Email confirmation is required');
  }
  if (
    identity.provider === 'clerk' &&
    app.db.externalSessionEnds.some((end) => end.provider === 'clerk' && end.kind === 'user' && end.externalId === identity.subject)
  ) {
    throw new DomainError('UNAUTHORIZED', 'The Clerk user has ended');
  }

  let user = app.db.users.find((item) => item.id === userId);
  const emailOwner = app.db.users.find((item) => emailsEqual(item.email, email));
  if (emailOwner && emailOwner.id !== userId) {
    throw new DomainError('CONFLICT', 'This email is already linked to another account');
  }
  if (user && !emailsEqual(user.email, email)) {
    throw new DomainError('CONFLICT', 'This account email changed; reconnect it before signing in');
  }

  if (!user) {
    user = createUnclaimedUser(app, {
      id: userId,
      email,
      displayName: identity.displayName,
      emailVerifiedAt: identity.verifiedAt,
    });
  } else if (user.emailVerifiedAt == null) {
    user.emailVerifiedAt = identity.verifiedAt;
  }

  return publicUser(user);
}

export async function beginGitHubOAuth(
  app: MultiplayerApp,
  input: { redirectTo?: string | null; reauthSessionToken?: string | null },
): Promise<{ state: string; authorizeUrl: string }> {
  const cfg = config();
  const redirectTo = sanitizeRedirect(input.redirectTo, cfg.authRedirectAllowlist);
  const { purpose, sessionId } = resolveAuthPurpose(app, input.reauthSessionToken);
  const state = randomToken('oas');
  const pkce = generatePkcePair();
  const createdAt = now();
  app.db.oauthStates.push({
    id: createId('ost'),
    stateHash: hashToken(state),
    provider: 'github',
    purpose,
    sessionId,
    redirectTo,
    codeVerifier: pkce.verifier,
    createdAt,
    expiresAt: createdAt + OAUTH_STATE_TTL_MS,
    consumedAt: null,
    claimHash: null,
    claimExpiresAt: null,
    stagedProviderUserId: null,
    stagedLogin: null,
    stagedEmail: null,
    stagedDisplayName: null,
    stagedAt: null,
    completionExpiresAt: null,
  });
  const authorizeUrl = app.adapters.auth.github.authorizeUrl({
    state,
    redirectUri: `${cfg.appUrl}/auth/callback`,
    codeChallenge: pkce.challenge,
  });
  return { state, authorizeUrl };
}

/**
 * Moves an account off its synthetic address onto a provider-verified one.
 *
 * Only in that direction, only when no other account holds the address, and never
 * onto another synthetic address: adopting the current placeholder onto itself left
 * the row unchanged and still stamped proof, which is a proven synthetic address —
 * a state the suite asserts cannot exist. The Postgres twin refuses the same three
 * cases inside adopt_user_email.
 */
function adoptPlaceholderEmail(
  app: MultiplayerApp,
  user: User,
  adopted: string,
  at: number,
): boolean {
  if (!isPlaceholderEmail(user.email)) return false;
  if (isPlaceholderEmail(adopted)) return false;
  if (emailsEqual(user.email, adopted)) return false;
  const taken = app.db.users.some(
    (item) => item.id !== user.id && emailsEqual(item.email, adopted),
  );
  if (taken) return false;
  user.email = adopted;
  user.emailVerifiedAt = at;
  return true;
}

export async function completeGitHubOAuth(
  app: MultiplayerApp,
  input: { state: string; code: string; ip?: string | null; userAgent?: string | null },
): Promise<AuthSessionResult> {
  const cfg = config();
  const stateHash = hashToken(input.state);
  const claim = randomToken('ocl');
  const claimedAt = now();
  const stateRow = app.db.oauthStates.find((item) => item.stateHash === stateHash);
  if (!stateRow || stateRow.consumedAt != null) throw new DomainError('NOT_FOUND', 'Not found');

  const alreadyStaged = stateRow.stagedAt != null;
  if (alreadyStaged) {
    if (stateRow.completionExpiresAt == null || stateRow.completionExpiresAt <= claimedAt) {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
  } else {
    if (
      stateRow.expiresAt <= claimedAt ||
      (stateRow.claimHash != null &&
        stateRow.claimExpiresAt != null &&
        stateRow.claimExpiresAt > claimedAt)
    ) {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
    stateRow.claimHash = hashToken(claim);
    stateRow.claimExpiresAt = claimedAt + OAUTH_CLAIM_LEASE_MS;
  }

  if (!alreadyStaged) {
    let exchanged: GitHubOAuthIdentity;
    try {
      exchanged = normalizeGitHubOAuthIdentity(
        await exchangeGitHubCodeWithDeadline(app.adapters.auth.github, {
          code: input.code,
          redirectUri: `${cfg.appUrl}/auth/callback`,
          codeVerifier: stateRow.codeVerifier ?? '',
        }),
      );
      if (exchanged.email != null && isPlaceholderEmail(exchanged.email)) {
        exchanged.email = null;
      }
      if (exchanged.email != null) {
        if (!isTransportSafeEmail(exchanged.email)) {
          throw new DomainError('UNAUTHORIZED', 'Unauthorized');
        }
        exchanged.email = normalizeEmail(exchanged.email);
      }
    } catch (error) {
      if (stateRow.claimHash === hashToken(claim) && stateRow.stagedAt == null) {
        stateRow.claimHash = null;
        stateRow.claimExpiresAt = null;
      }
      throw error;
    }

    // GitHub may have accepted its one-use code just before this process dies.
    // Without durable identity staging there is no honest replay; restart the flow.
    const stagedAt = now();
    if (
      stateRow.consumedAt != null ||
      stateRow.expiresAt <= stagedAt ||
      stateRow.claimHash !== hashToken(claim)
    ) {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
    stateRow.stagedProviderUserId = exchanged.providerUserId;
    stateRow.stagedLogin = exchanged.login;
    stateRow.stagedEmail = exchanged.email;
    stateRow.stagedDisplayName = exchanged.displayName;
    stateRow.stagedAt = stagedAt;
    stateRow.completionExpiresAt = stagedAt + OAUTH_COMPLETION_TTL_MS;
    stateRow.codeVerifier = null;
    stateRow.claimHash = null;
    stateRow.claimExpiresAt = null;
  }

  // Finalization is applied to a bounded copy. Any exception discards account,
  // identity, proof, session, refresh, and state-consumption mutations together.
  const finalApp = {
    db: structuredClone(app.db),
    adapters: app.adapters,
  } as MultiplayerApp;
  const finalAt = now();
  const finalState = finalApp.db.oauthStates.find((item) => item.stateHash === stateHash);
  if (
    !finalState ||
    finalState.consumedAt != null ||
    finalState.stagedAt == null ||
    finalState.completionExpiresAt == null ||
    finalState.completionExpiresAt <= finalAt ||
    finalState.stagedProviderUserId == null ||
    finalState.stagedLogin == null ||
    finalState.stagedDisplayName == null
  ) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  const identity: GitHubOAuthIdentity = {
    provider: 'github',
    providerUserId: finalState.stagedProviderUserId,
    login: finalState.stagedLogin,
    email: finalState.stagedEmail,
    displayName: finalState.stagedDisplayName,
  };
  finalState.consumedAt = finalAt;
  finalState.stagedProviderUserId = null;
  finalState.stagedLogin = null;
  finalState.stagedEmail = null;
  finalState.stagedDisplayName = null;
  finalState.stagedAt = null;
  finalState.completionExpiresAt = null;
  const at = finalAt;
  // A provider must never hand us an address in our own synthetic namespace:
  // those are unroutable, so "verified" is meaningless for them, and accepting
  // one would aim the email-link arm at another user's recovery row.
  if (identity.email != null && isPlaceholderEmail(identity.email)) {
    identity.email = null;
  }
  // Same canonical form the Postgres backend stores. Comparisons here already
  // trimmed (emailsEqual), but storage did not, so the two backends disagreed on
  // whether a padded provider address was the proven account or a new one.
  // Control characters are refused rather than stored: they are an encoding error
  // on Postgres and header injection in a real mail transport.
  const existingIdentity = finalApp.db.oauthIdentities.find(
    (item) => item.provider === 'github' && item.providerUserId === identity.providerUserId,
  );
  const redirectTo = sanitizeRedirect(finalState.redirectTo, cfg.authRedirectAllowlist);
  if (finalState.purpose === 'reauth') {
    // Reauth must not create users or link identities to anyone but the bound
    // session's user; validate the session before any mutation.
    if (!finalState.sessionId) throw new DomainError('NOT_FOUND', 'Not found');
    const session = finalApp.db.sessions.find(
      (item) => item.id === finalState.sessionId && item.revokedAt == null && item.expiresAt > at,
    );
    if (!session) throw new DomainError('NOT_FOUND', 'Not found');
    const sessionUserRow = finalApp.db.users.find((item) => item.id === session.userId);
    if (!sessionUserRow) throw new DomainError('NOT_FOUND', 'Not found');
    // Two ways to satisfy a step-up: the identity already belongs to this
    // account, or it matches an address this account has proven. Matching an
    // *unproven* address was the same defect as the sign-in arm — squat an
    // address, step up, and the provider identity binds to the squat, after which
    // the real owner's sign-in resolves through oauth_identities into it.
    const matchesSessionUser = existingIdentity
      ? existingIdentity.userId === sessionUserRow.id
      : identity.email != null &&
        emailsEqual(identity.email, sessionUserRow.email) &&
        sessionUserRow.emailVerifiedAt != null;
    if (!matchesSessionUser) throw new DomainError('NOT_FOUND', 'Not found');
    // Step-up adopts too; see the Postgres twin. Without this a user on a placeholder
    // who exposes an address and steps up stays synthetic, and their next magic-link
    // click creates the rival account that can never be merged.
    if (identity.email != null && isPlaceholderEmail(sessionUserRow.email)) {
      adoptPlaceholderEmail(finalApp, sessionUserRow, normalizeEmail(identity.email), at);
    }
    // Stamp before linking, matching the Postgres ordering exactly: a failed
    // step-up must leave no identity behind. Single-threaded here, so this is
    // about keeping one story true on both backends rather than a live race.
    const finished = finishReauth(finalApp, session.id, sessionUserRow, redirectTo);
    if (!existingIdentity) {
      finalApp.db.oauthIdentities.push({
        id: createId('oid'),
        userId: sessionUserRow.id,
        provider: 'github',
        providerUserId: identity.providerUserId,
        login: identity.login,
        createdAt: at,
      });
    }
    Object.assign(app.db, finalApp.db);
    return finished;
  }
  let user: StoredUser | undefined;
  let isNewUser = false;
  if (existingIdentity) {
    user = requireUser(finalApp, existingIdentity.userId);
    // Adopt the provider's address if this account is still on the synthetic one.
    //
    // A GitHub-first user whose provider email was private gets an unroutable
    // placeholder. When they later expose an address, this account had no way to
    // acquire it, so their next magic-link sign-in created a *second* account, with
    // no route to attach GitHub to it and no way to prove the first. Two reviewers
    // reported the resulting split as a user who cannot be made whole.
    //
    // Only from placeholder to real, and only if no other account holds the address:
    // adopting over a real address would let a provider rename an account's identity,
    // and adopting a taken address is the merge problem, which this does not solve.
    if (identity.email != null) {
      adoptPlaceholderEmail(finalApp, user, normalizeEmail(identity.email), at);
    }
  } else {
    // Resolve by the deterministic placeholder when the provider exposes no
    // verified email, instead of unconditionally creating. Skipping this lookup
    // let a second user be created on the same address (PG raised a unique
    // violation instead; both backends were wrong, in opposite directions).
    // The synthetic address is exempt because only this server can compute it
    // (see placeholderEmailFor), so a row holding one was created by this flow.
    const isRecovery = identity.email == null;
    const email = identity.email ?? placeholderEmailFor(identity.providerUserId);
    const candidate = resolveByEmail(finalApp, email, { carriesProof: isRecovery });
    if (candidate) {
      user = candidate;
      finalApp.db.oauthIdentities.push({
        id: createId('oid'),
        userId: user.id,
        provider: 'github',
        providerUserId: identity.providerUserId,
        login: identity.login,
        createdAt: at,
      });
    }
  }
  if (!user) {
    const email = identity.email ?? placeholderEmailFor(identity.providerUserId);
    user = createUnclaimedUser(finalApp, { email, displayName: identity.displayName });
    finalApp.db.oauthIdentities.push({
      id: createId('oid'),
      userId: user.id,
      provider: 'github',
      providerUserId: identity.providerUserId,
      login: identity.login,
      createdAt: at,
    });
    isNewUser = true;
  }
  // Only a provider-verified address reaches us (the live provider reads
  // /user/emails and takes verified entries only), so completing here is the
  // proof that makes later email-linking to this account legitimate.
  //
  // The addresses must actually match: a synthetic-address account whose provider
  // later reports an email would otherwise be marked "mailbox proven" for a
  // mailbox it does not hold, which is a lie the email-link arm would then trust.
  if (identity.email != null && emailsEqual(identity.email, user.email)) {
    user.emailVerifiedAt ??= at;
  }
  const issued = issueSession(finalApp, user.id, {
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
  const result = {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user: publicUser(user),
    isNewUser,
    redirectTo,
  };
  Object.assign(app.db, finalApp.db);
  return result;
}

export async function beginMagicLink(
  app: MultiplayerApp,
  input: { email: string; redirectTo?: string | null; reauthSessionToken?: string | null },
): Promise<{ requested: true }> {
  const cfg = config();
  const email = normalizeEmail(input.email);
  const redirectTo = sanitizeRedirect(input.redirectTo, cfg.authRedirectAllowlist);
  // Uniform response for both refusals: this method must never distinguish one
  // address from another. Control characters are refused here because they break
  // storage on Postgres and would be header injection in a real mail transport.
  if (!isTransportSafeEmail(email)) return { requested: true };
  if (isPlaceholderEmail(email)) return { requested: true };
  const { purpose, sessionId } = resolveAuthPurpose(app, input.reauthSessionToken);
  if (purpose === 'reauth' && sessionId) {
    const session = app.db.sessions.find((item) => item.id === sessionId);
    const sessionUserRow = session
      ? app.db.users.find((item) => item.id === session.userId)
      : undefined;
    // Step-up by email requires an already-proven address, because completion
    // enforces the same rule: minting anyway delivered a real link to a real inbox
    // that could only ever 404 on redemption.
    if (
      !sessionUserRow ||
      !emailsEqual(sessionUserRow.email, email) ||
      sessionUserRow.emailVerifiedAt == null
    ) {
      return { requested: true };
    }
  }
  const raw = randomToken('mlt');
  const createdAt = now();
  const existing = app.db.users.find((item) => emailsEqual(item.email, email));
  app.db.magicLinkTokens.push({
    id: createId('mlt'),
    email,
    userId: existing?.id ?? null,
    purpose,
    sessionId,
    redirectTo,
    tokenHash: hashToken(raw),
    createdAt,
    expiresAt: createdAt + MAGIC_LINK_TTL_MS,
    consumedAt: null,
  });
  await persistEmail(app, email, raw);
  return { requested: true };
}

export async function completeMagicLink(
  app: MultiplayerApp,
  input: { token: string; ip?: string | null; userAgent?: string | null },
): Promise<AuthSessionResult> {
  const cfg = config();
  const at = now();
  const row = app.db.magicLinkTokens.find((item) => item.tokenHash === hashToken(input.token));
  if (!row || row.consumedAt != null || row.expiresAt <= at) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  // Defense in depth against a token minted before the reservation existed.
  if (isPlaceholderEmail(row.email)) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  // A verification token must never redeem as a sign-in: that path transfers the
  // claim, which is the exact outcome verification exists to avoid.
  if (row.purpose === 'verify') {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  row.consumedAt = at;
  const redirectTo = sanitizeRedirect(row.redirectTo, cfg.authRedirectAllowlist);
  if (row.purpose === 'reauth') {
    // Reauth tokens are only minted for the session user's own email (§begin);
    // never create a user on this path.
    if (!row.sessionId) throw new DomainError('NOT_FOUND', 'Not found');
    const existing = resolveByEmail(app, row.email, { carriesProof: false });
    if (!existing) throw new DomainError('NOT_FOUND', 'Not found');
    return finishReauth(app, row.sessionId, existing, redirectTo);
  }
  let user = resolveByEmail(app, row.email, { carriesProof: true });
  let isNewUser = false;
  if (user) {
    // Redeeming a token delivered to the address proves control of it, and that
    // proof outranks an unproven claim on the same address. Signing the prover
    // into the account while leaving the previous holder's password and sessions
    // live would just make the takeover mutual.
    claimUnverifiedAccount(app, user, at);
  } else {
    const local = row.email.split('@')[0] ?? 'member';
    user = createUnclaimedUser(app, { email: row.email, displayName: local });
    isNewUser = true;
    // A brand-new account is created already proven — redeeming the token IS the proof —
    // rather than created and then "transferred" to itself.
    //
    // This path used to fall through to claimUnverifiedAccount as a way of stamping the
    // proof, which was harmless until round 13 gave the transfer a profile scrub: a first
    // magic-link signup then had its display name and bio reset to the generated handle,
    // while Postgres (which has no transfer on this path) kept the address's local part.
    // A reviewer found the divergence through the public contract, and it was durable —
    // claiming a username does not rewrite either field.
    user.emailVerifiedAt = at;
  }
  const issued = issueSession(app, user.id, {
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
  return {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user: publicUser(user),
    isNewUser,
    redirectTo,
  };
}

export async function claimUsername(
  app: MultiplayerApp,
  sessionToken: string,
  username: string,
): Promise<User> {
  // Session-bound, not id-bound. This took a bare userId, which made the round-9
  // transfer worse rather than better: releasing the handle so the mailbox owner
  // could onboard also let the person who had just been signed out take it back,
  // and they are the one party who already knows the id. The owner then got
  // CONFLICT on the account they had just proven.
  const at = now();
  const session = app.db.sessions.find(
    (item) => item.token === hashToken(sessionToken) && item.revokedAt == null && item.expiresAt > at,
  );
  // UNAUTHORIZED, like every other session-gated method (listSessions, revokeSession,
  // reauthenticate). A dead session is not a missing resource, and answering 404 sends
  // the web layer to a not-found page instead of the sign-in flow.
  if (!session) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  const userId = session.userId;
  const user = requireUser(app, userId);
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
  const taken = app.db.users.some(
    (item) => item.id !== userId && normalizeUsername(item.username) === normalized,
  );
  if (taken) {
    throw new DomainError('CONFLICT', 'Username unavailable');
  }
  user.username = normalized;
  user.usernameClaimedAt = at;
  return publicUser(user);
}

export async function listSessions(
  app: MultiplayerApp,
  sessionToken: string,
): Promise<SessionSummary[]> {
  const current = liveSession(app, sessionToken);
  return app.db.sessions
    .filter(
      (item) => item.userId === current.userId && item.revokedAt == null && item.expiresAt > now(),
    )
    .map((item) => ({
      id: item.id,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
      lastUsedAt: item.lastUsedAt,
      reauthenticatedAt: item.reauthenticatedAt,
      ip: item.ip,
      userAgent: item.userAgent,
      current: item.id === current.id,
    }))
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

export async function revokeSession(
  app: MultiplayerApp,
  sessionToken: string,
  sessionId: string,
): Promise<void> {
  const current = liveSession(app, sessionToken);
  const target = app.db.sessions.find(
    (item) => item.id === sessionId && item.userId === current.userId,
  );
  if (!target || target.revokedAt != null) {
    throw new DomainError('NOT_FOUND', 'Session not found');
  }
  if (target.id !== current.id) {
    await requireRecentReauth(app, sessionToken);
  }
  revokeSessionFamily(app, target);
}

export async function revokeExternalSessions(
  app: MultiplayerApp,
  input: { provider: 'clerk'; externalSessionId?: string; userSubject?: string },
): Promise<number> {
  const target = externalRevocationTarget(input);
  const at = now();
  // Recorded even when nothing is linked yet, so an exchange still in flight cannot link to it later.
  const kind = target.userId != null ? 'user' : 'session';
  const externalId = target.userId != null ? target.externalUserId : target.externalSessionId;
  if (!app.db.externalSessionEnds.some((end) => end.provider === 'clerk' && end.kind === kind && end.externalId === externalId)) {
    app.db.externalSessionEnds.push({ provider: 'clerk', kind, externalId, endedAt: at });
  }
  let revoked = 0;
  for (const session of app.db.sessions) {
    const matches = target.userId != null
      ? session.userId === target.userId
      : session.externalSession?.provider === 'clerk' && session.externalSession.id === target.externalSessionId;
    if (!matches) continue;
    if (session.revokedAt == null) revoked += 1;
    revokeSessionFamily(app, session, session.revokedAt ?? at);
  }
  return revoked;
}

export async function revokeOtherSessions(
  app: MultiplayerApp,
  sessionToken: string,
): Promise<{ revoked: number }> {
  const current = liveSession(app, sessionToken);
  await requireRecentReauth(app, sessionToken);
  let revoked = 0;
  for (const session of app.db.sessions) {
    if (session.userId !== current.userId || session.id === current.id) continue;
    if (session.revokedAt != null) continue;
    revokeSessionFamily(app, session);
    revoked += 1;
  }
  return { revoked };
}

export async function signOut(app: MultiplayerApp, sessionToken: string): Promise<void> {
  const session = liveSession(app, sessionToken);
  revokeSessionFamily(app, session);
}

export async function refreshSession(
  app: MultiplayerApp,
  refreshToken: string,
): Promise<{ token: string; refreshToken: string; user: User }> {
  const tokenHash = hashToken(refreshToken);
  const row = app.db.refreshTokens.find((item) => item.tokenHash === tokenHash);
  if (!row) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  const session = app.db.sessions.find((item) => item.id === row.sessionId);
  if (!session) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  const at = now();
  if (row.consumedAt != null) {
    // Grace window: a concurrent duplicate of the same refresh is not a stolen
    // token being replayed, and revoking on it destroyed the session the winning
    // call had just rotated into. Mirrors the Postgres path.
    if (at - row.consumedAt > REFRESH_REUSE_GRACE_MS) {
      revokeSessionFamily(app, session, at);
    }
    throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  }
  if (row.expiresAt <= at || session.revokedAt != null || session.expiresAt <= at) {
    throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  }
  row.consumedAt = at;
  session.expiresAt = at + SESSION_TTL_MS;
  const nextToken = randomToken('tok');
  const nextRefresh = randomToken('rfr');
  session.token = hashToken(nextToken);
  app.db.refreshTokens.push({
    id: createId('rft'),
    sessionId: session.id,
    tokenHash: hashToken(nextRefresh),
    createdAt: at,
    expiresAt: at + REFRESH_TTL_MS,
    consumedAt: null,
  });
  const user = requireUser(app, session.userId);
  return { token: nextToken, refreshToken: nextRefresh, user: publicUser(user) };
}

export async function reauthenticate(
  app: MultiplayerApp,
  sessionToken: string,
  password: string,
): Promise<void> {
  const session = liveSession(app, sessionToken);
  const user = requireUser(app, session.userId);
  if (!verifyPassword(password, user.passwordHash)) {
    throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
  }
  session.reauthenticatedAt = now();
}

export async function requireRecentReauth(
  app: MultiplayerApp,
  sessionToken: string,
): Promise<void> {
  const session = liveSession(app, sessionToken);
  if (session.reauthenticatedAt == null || now() - session.reauthenticatedAt > REAUTH_WINDOW_MS) {
    throw reauthRequiredError();
  }
}

export async function revokeInvite(
  app: MultiplayerApp,
  actorId: string,
  inviteId: string,
): Promise<void> {
  const invite = app.db.projectInvites.find((item) => item.id === inviteId);
  if (!invite) throw new DomainError('NOT_FOUND', 'Invite not found');
  const project = requireProject(app, invite.projectId);
  try {
    await app.requireCap(actorId, project, 'project.invite');
  } catch (error) {
    if (error instanceof DomainError && error.code === 'FORBIDDEN') {
      throw new DomainError('NOT_FOUND', 'Invite not found');
    }
    throw error;
  }
  invite.revokedAt ??= now();
}

export async function createProjectJoinLink(
  app: MultiplayerApp,
  actorId: string,
  projectId: string,
  input?: { expiresInMs?: number },
): Promise<{ id: string; token: string; expiresAt: number }> {
  const project = requireProject(app, projectId);
  await app.requireCap(actorId, project, 'project.invite');
  if (project.visibility === 'PRIVATE') {
    throw new DomainError('INVALID_STATE', 'Private projects are invite-only');
  }
  if (project.archivedAt != null || project.status !== 'ACTIVE') {
    throw new DomainError('INVALID_STATE', 'Project cannot create join links in its current state');
  }
  const duration = input?.expiresInMs ?? JOIN_LINK_TTL_MS;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 30 * 24 * 60 * 60 * 1000) {
    throw new DomainError('INVALID_INPUT', 'Join link duration must be between 1ms and 30 days');
  }
  const createdAt = now();
  const token = randomToken('pjl');
  const expiresAt = createdAt + duration;
  const link: ProjectJoinLinkRecord = {
    id: createId('pjl'),
    projectId,
    tokenHash: hashToken(token),
    createdByUserId: actorId,
    createdAt,
    expiresAt,
    revokedAt: null,
  };
  app.db.projectJoinLinks.push(link);
  return { id: link.id, token, expiresAt };
}

export async function revokeProjectJoinLink(
  app: MultiplayerApp,
  actorId: string,
  projectId: string,
  linkId: string,
): Promise<void> {
  const link = app.db.projectJoinLinks.find(
    (item) => item.id === linkId && item.projectId === projectId,
  );
  if (!link) throw new DomainError('NOT_FOUND', 'Join link not found');
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project) throw new DomainError('NOT_FOUND', 'Join link not found');
  try {
    await app.requireCap(actorId, project, 'project.invite');
  } catch (error) {
    if (error instanceof DomainError && error.code === 'FORBIDDEN') {
      throw new DomainError('NOT_FOUND', 'Join link not found');
    }
    throw error;
  }
  // First revocation wins. Overwriting moved the timestamp on every repeat call, so the
  // same two calls left the two backends recording different moments for when the link
  // died — Postgres updates only while revoked_at is null.
  link.revokedAt ??= now();
}

export async function listProjectJoinLinks(
  app: MultiplayerApp,
  actorId: string,
  projectId: string,
): Promise<ProjectJoinLinkSummary[]> {
  const project = requireProject(app, projectId);
  await app.requireCap(actorId, project, 'project.invite');
  return app.db.projectJoinLinks
    .filter((item) => item.projectId === projectId)
    .map((item) => ({
      id: item.id,
      projectId: item.projectId,
      createdByUserId: item.createdByUserId,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
      revokedAt: item.revokedAt,
    }))
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

export async function joinProjectByLink(
  app: MultiplayerApp,
  userId: string,
  token: string,
): Promise<{ member: ProjectMember; projectSlug: string }> {
  requireUser(app, userId);
  const link = app.db.projectJoinLinks.find((item) => item.tokenHash === hashToken(token));
  if (!link || !isLiveJoinLink(link)) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  const project = app.db.projects.find((item) => item.id === link.projectId);
  // PRIVATE projects can never mint links, but guard against future visibility transitions.
  if (
    !project ||
    project.archivedAt != null ||
    project.status !== 'ACTIVE' ||
    project.visibility === 'PRIVATE'
  ) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  let member = app.db.projectMembers.find(
    (item) => item.projectId === project.id && item.userId === userId,
  );
  if (!member) {
    member = {
      projectId: project.id,
      userId,
      role: 'MEMBER',
      sponsored: false,
      createdAt: now(),
    };
    insertChannelHistoryMember(app.db, member);
  }
  terminalizePendingJoinRequest(app, project.id, userId, userId);
  return { member: { ...member }, projectSlug: project.slug };
}

function canAddressProject(
  app: MultiplayerApp,
  userId: string,
  projectId: string,
  linkToken?: string,
): boolean {
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project) return false;
  if (project.archivedAt != null || project.status !== 'ACTIVE') return false;
  if (project.visibility === 'PRIVATE') return false;
  if (project.visibility === 'PUBLIC') return true;
  if (linkToken) {
    const link = app.db.projectJoinLinks.find((item) => item.tokenHash === hashToken(linkToken));
    if (
      link &&
      link.projectId === projectId &&
      isLiveJoinLink(link)
    ) return true;
  }
  const member = app.db.projectMembers.some(
    (item) => item.projectId === projectId && item.userId === userId,
  );
  if (member) return true;
  const invited = app.db.projectInvites.some(
    (invite) =>
      invite.projectId === projectId &&
      isLiveInvite(invite) &&
      emailsEqual(invite.email, requireUser(app, userId).email),
  );
  return invited;
}

export async function requestToJoin(
  app: MultiplayerApp,
  userId: string,
  projectId: string,
  input?: { message?: string; linkToken?: string },
): Promise<JoinRequest> {
  requireUser(app, userId);
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project || !canAddressProject(app, userId, projectId, input?.linkToken)) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  if (
    app.db.projectMembers.some(
      (item) => item.projectId === projectId && item.userId === userId,
    ) ||
    app.db.joinRequests.some(
      (item) =>
        item.projectId === projectId && item.userId === userId && item.status === 'APPROVED',
    )
  ) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  const existing = app.db.joinRequests.find(
    (item) => item.projectId === projectId && item.userId === userId && item.status === 'PENDING',
  );
  if (existing) return { ...existing };
  const request: JoinRequest = {
    id: createId('jnr'),
    projectId,
    userId,
    message: input?.message ?? '',
    status: 'PENDING',
    createdAt: now(),
    decidedAt: null,
    decidedByUserId: null,
  };
  app.db.joinRequests.push(request);
  notifyMaintainers(app, projectId, `${requireUser(app, userId).displayName} requested to join`);
  return { ...request };
}

export async function listJoinRequests(
  app: MultiplayerApp,
  actorId: string,
  projectId: string,
): Promise<JoinRequest[]> {
  const project = requireProject(app, projectId);
  await app.requireCap(actorId, project, 'project.manage_roles');
  return app.db.joinRequests
    .filter((item) => item.projectId === projectId)
    .sort((left, right) => {
      if (left.status === 'PENDING' && right.status !== 'PENDING') return -1;
      if (left.status !== 'PENDING' && right.status === 'PENDING') return 1;
      return left.createdAt - right.createdAt || left.id.localeCompare(right.id);
    })
    .map((request) => ({ ...request }));
}

async function decideJoinRequest(
  app: MultiplayerApp,
  sessionToken: string,
  requestId: string,
  status: 'APPROVED' | 'DENIED',
): Promise<JoinRequest> {
  const actor = liveSession(app, sessionToken);
  const request = app.db.joinRequests.find((item) => item.id === requestId);
  if (!request) throw new DomainError('NOT_FOUND', 'Not found');
  const project = requireProject(app, request.projectId);
  try {
    await app.requireCap(actor.userId, project, 'project.manage_roles');
  } catch (error) {
    if (error instanceof DomainError && error.code === 'FORBIDDEN') {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
    throw error;
  }
  // Terminal requests stay terminal; a decided row cannot be flipped.
  if (
    request.status !== 'PENDING' ||
    project.archivedAt != null ||
    project.status !== 'ACTIVE'
  ) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  request.status = status;
  request.decidedAt = now();
  request.decidedByUserId = actor.userId;
  if (status === 'APPROVED') {
    const existing = app.db.projectMembers.find(
      (item) => item.projectId === request.projectId && item.userId === request.userId,
    );
    if (!existing) {
      insertChannelHistoryMember(app.db, {
        projectId: request.projectId,
        userId: request.userId,
        role: 'MEMBER',
        sponsored: false,
        createdAt: now(),
      });
    }
    notify(app, request.userId, 'Join request approved', `You can now access ${project.name}.`);
  }
  return { ...request };
}

export async function approveJoinRequest(
  app: MultiplayerApp,
  sessionToken: string,
  requestId: string,
): Promise<JoinRequest> {
  return decideJoinRequest(app, sessionToken, requestId, 'APPROVED');
}

export async function denyJoinRequest(
  app: MultiplayerApp,
  sessionToken: string,
  requestId: string,
): Promise<JoinRequest> {
  return decideJoinRequest(app, sessionToken, requestId, 'DENIED');
}

export async function setMemberRole(
  app: MultiplayerApp,
  sessionToken: string,
  projectId: string,
  userId: string,
  role: ProjectRole,
): Promise<ProjectMember> {
  return withTaskPublicationWrite(app, async () => {
  const actor = liveSession(app, sessionToken);
  const project = requireProject(app, projectId);
  await app.requireCap(actor.userId, project, 'project.manage_roles');
  await requireRecentReauth(app, sessionToken);
  const member = app.db.projectMembers.find(
    (item) => item.projectId === projectId && item.userId === userId,
  );
  if (!member) throw new DomainError('NOT_FOUND', 'Member not found');
  if (project.ownerUserId === userId && role !== 'OWNER') {
    throw new DomainError('INVALID_STATE', 'Cannot change the owner role');
  }
  if (role === 'OWNER' && project.ownerUserId !== userId) {
    throw new DomainError('INVALID_STATE', 'Cannot grant ownership');
  }
  if (
    project.ownerUserId !== userId &&
    isActiveBuilderRole(role) &&
    !isActiveBuilderRole(member.role)
  ) {
    if (project.archivedAt != null || project.status !== 'ACTIVE') {
      throw new DomainError('INVALID_STATE', 'Project must be active to grant Builder access');
    }
    if (member.sponsored) {
      await app.requireCap(actor.userId, project, 'billing.manage');
      const sponsoredUsed = app.db.projectMembers.filter(
        (item) =>
          item.projectId === projectId && item.sponsored && isActiveBuilderRole(item.role),
      ).length;
      const max = numericEntitlement(
        await app.projectEntitlements(projectId),
        'sponsored_builder_slots',
        0,
      );
      if (sponsoredUsed >= max) {
        throw new DomainError('QUOTA_EXCEEDED', 'No sponsored builder slots remaining', {
          used: sponsoredUsed,
          max,
        });
      }
    } else {
      assertExternalBuilderQuota({
        unsponsoredExternalBuilderCount: await app.externalUnsponsoredBuilderCount(userId),
        effective: await app.userEntitlements(userId),
        sponsored: false,
      });
    }
  }
  const grantsBuilderAccess = !isActiveBuilderRole(member.role) && isActiveBuilderRole(role);
  member.role = role;
  if (grantsBuilderAccess) {
    completeBuilderAccessTransition(app, actor.userId, projectId, userId);
  }
  return { ...member };
  });
}

export async function removeMember(
  app: MultiplayerApp,
  sessionToken: string,
  projectId: string,
  userId: string,
): Promise<void> {
  return withTaskPublicationWrite(app, async () => {
  const actor = liveSession(app, sessionToken);
  const project = requireProject(app, projectId);
  // Authorization gates run before any membership/owner disclosure so an
  // unauthorized caller cannot probe membership or owner identity by id.
  if (actor.userId !== userId) {
    await app.requireCap(actor.userId, project, 'project.manage_roles');
    await requireRecentReauth(app, sessionToken);
  }
  const memberIndex = app.db.projectMembers.findIndex(
    (item) => item.projectId === projectId && item.userId === userId,
  );
  if (memberIndex < 0) throw new DomainError('NOT_FOUND', 'Member not found');
  if (project.ownerUserId === userId) {
    throw new DomainError('INVALID_STATE', 'Cannot remove the project owner');
  }
  removeChannelHistoryMember(app.db, memberIndex);
  });
}

export function isLiveInviteForAccess(
  invite: Pick<ProjectInvite, 'role' | 'revokedAt' | 'acceptedAt' | 'expiresAt' | 'createdAt'>,
): boolean {
  // Legacy OWNER-role invites (pre-guard rows) grant no addressability:
  // they can never be accepted, so they must not unlock views or joins.
  return invite.role !== 'OWNER' && isLiveInvite(invite);
}

export async function requestEmailVerification(
  app: MultiplayerApp,
  sessionToken: string,
): Promise<{ requested: true }> {
  const at = now();
  const session = app.db.sessions.find(
    (item) => item.token === hashToken(sessionToken) && item.revokedAt == null && item.expiresAt > at,
  );
  const user = session ? app.db.users.find((item) => item.id === session.userId) : undefined;
  // Uniform response even for a dead session or an already-proven address: this
  // method must not report whether either is true.
  if (!session || !user || user.emailVerifiedAt != null) return { requested: true };
  if (!isTransportSafeEmail(user.email) || isPlaceholderEmail(user.email)) {
    return { requested: true };
  }
  const raw = randomToken('mlt');
  app.db.magicLinkTokens.push({
    id: createId('mlt'),
    email: user.email,
    userId: user.id,
    purpose: 'verify',
    // Recorded for audit only: completion matches on the account, not on this id, so
    // that opening the link on a second signed-in device works. Do not "restore"
    // session matching here — the account check is what makes completion proof of
    // both mailbox control and account holding.
    sessionId: session.id,
    redirectTo: '',
    tokenHash: hashToken(raw),
    createdAt: at,
    expiresAt: at + MAGIC_LINK_TTL_MS,
    consumedAt: null,
  });
  await persistEmail(app, user.email, raw, 'verify');
  return { requested: true };
}

export async function completeEmailVerification(
  app: MultiplayerApp,
  input: { token: string; sessionToken: string },
): Promise<User> {
  const at = now();
  const row = app.db.magicLinkTokens.find((item) => item.tokenHash === hashToken(input.token));
  if (!row || row.consumedAt != null || row.expiresAt <= at || row.purpose !== 'verify') {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  const session = app.db.sessions.find(
    (item) =>
      item.token === hashToken(input.sessionToken) &&
      item.revokedAt == null &&
      item.expiresAt > at,
  );
  // The redeemer must already hold the account the link was minted for: proof of
  // the mailbox alone would let one click by the real mailbox owner stamp an
  // account somebody else registered at their address. Matched on the account
  // rather than the originating session, so a second signed-in device works.
  if (!session || session.userId !== row.userId) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  const user = app.db.users.find((item) => item.id === row.userId);
  if (!user || !emailsEqual(user.email, row.email)) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  row.consumedAt = at;
  user.emailVerifiedAt ??= at;
  return publicUser(user);
}
