import { loadConfig } from '@multiplayer/config';
import {
  assertExternalBuilderQuota,
  DomainError,
  grantFromPlan,
  isReservedUsername,
  isValidUsername,
  normalizeUsername,
  type ProjectRole,
} from '@multiplayer/domain';
import { hashPassword, verifyPassword, type MultiplayerApp } from '../app.js';
import { createId, now } from '../ids.js';
import type {
  JoinRequest,
  ProjectInvite,
  ProjectJoinLinkRecord,
  ProjectMember,
  Session,
  User,
} from '../models.js';
import type { AuthSessionResult, ProjectJoinLinkSummary, SessionSummary } from '../query-types.js';
import {
  INVITE_TTL_MS,
  JOIN_LINK_TTL_MS,
  MAGIC_LINK_TTL_MS,
  OAUTH_STATE_TTL_MS,
  REAUTH_WINDOW_MS,
  REFRESH_TTL_MS,
  SESSION_TTL_MS,
} from './constants.js';
import { reauthRequiredError } from './errors.js';
import { sanitizeRedirect } from './redirects.js';
import { generatePkcePair, hashToken, randomToken } from './tokens.js';

let unknownUserPasswordHash: string | undefined;

function dummyPasswordHash(): string {
  unknownUserPasswordHash ??= hashPassword('__multiplayer_unknown_user__');
  return unknownUserPasswordHash;
}

function config() {
  return loadConfig();
}

function requireUser(app: MultiplayerApp, userId: string): User {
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

function isLiveInvite(invite: ProjectInvite, at = now()): boolean {
  if (invite.revokedAt != null) return false;
  if (invite.acceptedAt != null) return false;
  const expiresAt = invite.expiresAt ?? invite.createdAt + INVITE_TTL_MS;
  return expiresAt > at;
}

function isLiveJoinLink(link: ProjectJoinLinkRecord, at = now()): boolean {
  return link.revokedAt == null && link.expiresAt > at;
}

function emailsEqual(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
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
  input: { email: string; displayName: string },
): User {
  const id = createId('usr');
  const suffix = id.replace(/^usr_/, '').slice(-12);
  const username = `pending-${suffix}`;
  const createdAt = now();
  const user: User = {
    id,
    email: input.email,
    username,
    displayName: input.displayName,
    passwordHash: hashPassword(randomToken('pw')),
    bio: `${input.displayName} on MULTIPLAYER`,
    locale: 'en',
    isPlatformAdmin: false,
    createdAt,
    usernameClaimedAt: null,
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
  user: User,
  redirectTo: string,
): AuthSessionResult {
  const session = app.db.sessions.find((item) => item.id === sessionId);
  if (!session || session.userId !== user.id || session.revokedAt != null || session.expiresAt <= now()) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  session.reauthenticatedAt = now();
  return {
    token: '',
    refreshToken: '',
    user,
    isNewUser: false,
    redirectTo: sanitizeRedirect(redirectTo, config().authRedirectAllowlist),
  };
}

async function persistEmail(app: MultiplayerApp, toAddress: string, rawToken: string): Promise<void> {
  const appUrl = config().appUrl;
  const body = `Sign in: ${appUrl}/auth/magic-link/verify?token=${rawToken}`;
  const createdAt = now();
  app.db.emails.push({
    id: createId('eml'),
    toAddress,
    subject: 'Sign in to MULTIPLAYER',
    body,
    createdAt,
    sentAt: createdAt,
  });
  await app.adapters.auth.email.deliver({
    toAddress,
    subject: 'Sign in to MULTIPLAYER',
    body,
  });
}

export async function signIn(
  app: MultiplayerApp,
  email: string,
  password: string,
): Promise<{ token: string; refreshToken: string; user: User }> {
  const user = app.db.users.find((item) => item.email === email);
  const ok = verifyPassword(password, user?.passwordHash ?? dummyPasswordHash());
  if (!user || !ok) {
    throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
  }
  const issued = issueSession(app, user.id);
  return { token: issued.token, refreshToken: issued.refreshToken, user };
}

export async function sessionUser(app: MultiplayerApp, token: string | null): Promise<User | null> {
  if (!token) return null;
  const session = findLiveSession(app, token);
  if (!session) return null;
  const at = now();
  if (session.lastUsedAt == null || at - session.lastUsedAt >= 60_000) {
    session.lastUsedAt = at;
  }
  return app.db.users.find((item) => item.id === session.userId) ?? null;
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
  });
  const authorizeUrl = app.adapters.auth.github.authorizeUrl({
    state,
    redirectUri: `${cfg.appUrl}/auth/callback`,
    codeChallenge: pkce.challenge,
  });
  return { state, authorizeUrl };
}

export async function completeGitHubOAuth(
  app: MultiplayerApp,
  input: { state: string; code: string; ip?: string | null; userAgent?: string | null },
): Promise<AuthSessionResult> {
  const cfg = config();
  const at = now();
  const stateRow = app.db.oauthStates.find((item) => item.stateHash === hashToken(input.state));
  if (!stateRow || stateRow.consumedAt != null || stateRow.expiresAt <= at) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  stateRow.consumedAt = at;
  const identity = await app.adapters.auth.github.exchangeCode({
    code: input.code,
    redirectUri: `${cfg.appUrl}/auth/callback`,
    codeVerifier: stateRow.codeVerifier,
  });
  const existingIdentity = app.db.oauthIdentities.find(
    (item) => item.provider === 'github' && item.providerUserId === identity.providerUserId,
  );
  const redirectTo = sanitizeRedirect(stateRow.redirectTo, cfg.authRedirectAllowlist);
  if (stateRow.purpose === 'reauth') {
    // Reauth must not create users or link identities to anyone but the bound
    // session's user; validate the session before any mutation.
    if (!stateRow.sessionId) throw new DomainError('NOT_FOUND', 'Not found');
    const session = app.db.sessions.find(
      (item) =>
        item.id === stateRow.sessionId && item.revokedAt == null && item.expiresAt > at,
    );
    if (!session) throw new DomainError('NOT_FOUND', 'Not found');
    const sessionUserRow = app.db.users.find((item) => item.id === session.userId);
    if (!sessionUserRow) throw new DomainError('NOT_FOUND', 'Not found');
    const matchesSessionUser = existingIdentity
      ? existingIdentity.userId === sessionUserRow.id
      : identity.email != null && emailsEqual(identity.email, sessionUserRow.email);
    if (!matchesSessionUser) throw new DomainError('NOT_FOUND', 'Not found');
    if (!existingIdentity) {
      app.db.oauthIdentities.push({
        id: createId('oid'),
        userId: sessionUserRow.id,
        provider: 'github',
        providerUserId: identity.providerUserId,
        login: identity.login,
        createdAt: at,
      });
    }
    return finishReauth(app, session.id, sessionUserRow, redirectTo);
  }
  let user: User | undefined;
  let isNewUser = false;
  if (existingIdentity) {
    user = requireUser(app, existingIdentity.userId);
  } else if (identity.email) {
    user = app.db.users.find((item) => emailsEqual(item.email, identity.email ?? '')) ?? undefined;
    if (user) {
      app.db.oauthIdentities.push({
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
    const email = identity.email ?? `gh-${identity.providerUserId}@placeholder.invalid`;
    user = createUnclaimedUser(app, { email, displayName: identity.displayName });
    app.db.oauthIdentities.push({
      id: createId('oid'),
      userId: user.id,
      provider: 'github',
      providerUserId: identity.providerUserId,
      login: identity.login,
      createdAt: at,
    });
    isNewUser = true;
  }
  const issued = issueSession(app, user.id, {
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
  return {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user,
    isNewUser,
    redirectTo,
  };
}

export async function beginMagicLink(
  app: MultiplayerApp,
  input: { email: string; redirectTo?: string | null; reauthSessionToken?: string | null },
): Promise<{ requested: true }> {
  const cfg = config();
  const email = input.email.toLowerCase();
  const redirectTo = sanitizeRedirect(input.redirectTo, cfg.authRedirectAllowlist);
  const { purpose, sessionId } = resolveAuthPurpose(app, input.reauthSessionToken);
  if (purpose === 'reauth' && sessionId) {
    const session = app.db.sessions.find((item) => item.id === sessionId);
    const sessionUserRow = session ? app.db.users.find((item) => item.id === session.userId) : undefined;
    if (!sessionUserRow || !emailsEqual(sessionUserRow.email, email)) {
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
  row.consumedAt = at;
  const redirectTo = sanitizeRedirect(row.redirectTo, cfg.authRedirectAllowlist);
  if (row.purpose === 'reauth') {
    // Reauth tokens are only minted for the session user's own email (§begin);
    // never create a user on this path.
    if (!row.sessionId) throw new DomainError('NOT_FOUND', 'Not found');
    const existing = app.db.users.find((item) => emailsEqual(item.email, row.email));
    if (!existing) throw new DomainError('NOT_FOUND', 'Not found');
    return finishReauth(app, row.sessionId, existing, redirectTo);
  }
  let user = app.db.users.find((item) => emailsEqual(item.email, row.email));
  let isNewUser = false;
  if (!user) {
    const local = row.email.split('@')[0] ?? 'member';
    user = createUnclaimedUser(app, { email: row.email, displayName: local });
    isNewUser = true;
  }
  const issued = issueSession(app, user.id, {
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
  return {
    token: issued.token,
    refreshToken: issued.refreshToken,
    user,
    isNewUser,
    redirectTo,
  };
}

export async function claimUsername(app: MultiplayerApp, userId: string, username: string): Promise<User> {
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
  user.usernameClaimedAt = now();
  return user;
}

export async function listSessions(app: MultiplayerApp, sessionToken: string): Promise<SessionSummary[]> {
  const current = liveSession(app, sessionToken);
  return app.db.sessions
    .filter((item) => item.userId === current.userId && item.revokedAt == null && item.expiresAt > now())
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
  const target = app.db.sessions.find((item) => item.id === sessionId && item.userId === current.userId);
  if (!target || target.revokedAt != null) {
    throw new DomainError('NOT_FOUND', 'Session not found');
  }
  if (target.id !== current.id) {
    await requireRecentReauth(app, sessionToken);
  }
  revokeSessionFamily(app, target);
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
    revokeSessionFamily(app, session, at);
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
  return { token: nextToken, refreshToken: nextRefresh, user };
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

export async function requireRecentReauth(app: MultiplayerApp, sessionToken: string): Promise<void> {
  const session = liveSession(app, sessionToken);
  if (session.reauthenticatedAt == null || now() - session.reauthenticatedAt > REAUTH_WINDOW_MS) {
    throw reauthRequiredError();
  }
}

export async function revokeInvite(app: MultiplayerApp, actorId: string, inviteId: string): Promise<void> {
  const invite = app.db.projectInvites.find((item) => item.id === inviteId);
  if (!invite) throw new DomainError('NOT_FOUND', 'Invite not found');
  const project = requireProject(app, invite.projectId);
  await app.requireCap(actorId, project, 'project.invite');
  invite.revokedAt = now();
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
  const createdAt = now();
  const token = randomToken('pjl');
  const expiresAt = createdAt + (input?.expiresInMs ?? JOIN_LINK_TTL_MS);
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
  const project = requireProject(app, projectId);
  await app.requireCap(actorId, project, 'project.invite');
  const link = app.db.projectJoinLinks.find((item) => item.id === linkId && item.projectId === projectId);
  if (!link) throw new DomainError('NOT_FOUND', 'Join link not found');
  link.revokedAt = now();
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
  const project = requireProject(app, link.projectId);
  // PRIVATE projects can never mint links, but guard against future visibility transitions.
  if (project.archivedAt != null || project.status === 'ARCHIVED' || project.visibility === 'PRIVATE') {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  let member = app.db.projectMembers.find((item) => item.projectId === project.id && item.userId === userId);
  if (!member) {
    member = {
      projectId: project.id,
      userId,
      role: 'MEMBER',
      sponsored: false,
      createdAt: now(),
    };
    app.db.projectMembers.push(member);
  }
  return { member, projectSlug: project.slug };
}

function canAddressProject(
  app: MultiplayerApp,
  userId: string,
  projectId: string,
  linkToken?: string,
): boolean {
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project) return false;
  if (project.visibility === 'PRIVATE') return false;
  if (project.visibility === 'PUBLIC') return true;
  if (linkToken) {
    const link = app.db.projectJoinLinks.find((item) => item.tokenHash === hashToken(linkToken));
    if (link && link.projectId === projectId && isLiveJoinLink(link)) return true;
  }
  const member = app.db.projectMembers.some((item) => item.projectId === projectId && item.userId === userId);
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
  const existing = app.db.joinRequests.find(
    (item) => item.projectId === projectId && item.userId === userId && item.status === 'PENDING',
  );
  if (existing) return existing;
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
  return request;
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
    });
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
  await app.requireCap(actor.userId, project, 'project.manage_roles');
  // Terminal requests stay terminal; a decided row cannot be flipped.
  if (request.status !== 'PENDING') throw new DomainError('NOT_FOUND', 'Not found');
  request.status = status;
  request.decidedAt = now();
  request.decidedByUserId = actor.userId;
  if (status === 'APPROVED') {
    const existing = app.db.projectMembers.find(
      (item) => item.projectId === request.projectId && item.userId === request.userId,
    );
    if (!existing) {
      app.db.projectMembers.push({
        projectId: request.projectId,
        userId: request.userId,
        role: 'MEMBER',
        sponsored: false,
        createdAt: now(),
      });
    }
    notify(app, request.userId, 'Join request approved', `You can now access ${project.name}.`);
  }
  return request;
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
  const actor = liveSession(app, sessionToken);
  const project = requireProject(app, projectId);
  await app.requireCap(actor.userId, project, 'project.manage_roles');
  await requireRecentReauth(app, sessionToken);
  const member = app.db.projectMembers.find((item) => item.projectId === projectId && item.userId === userId);
  if (!member) throw new DomainError('NOT_FOUND', 'Member not found');
  if (project.ownerUserId === userId && role !== 'OWNER') {
    throw new DomainError('INVALID_STATE', 'Cannot change the owner role');
  }
  if (role === 'OWNER' && project.ownerUserId !== userId) {
    throw new DomainError('INVALID_STATE', 'Cannot grant ownership');
  }
  if (role === 'BUILDER' && project.ownerUserId !== userId && !member.sponsored && member.role !== 'BUILDER') {
    assertExternalBuilderQuota({
      unsponsoredExternalBuilderCount: await app.externalUnsponsoredBuilderCount(userId),
      effective: await app.userEntitlements(userId),
      sponsored: false,
    });
  }
  member.role = role;
  return member;
}

export async function removeMember(
  app: MultiplayerApp,
  sessionToken: string,
  projectId: string,
  userId: string,
): Promise<void> {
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
  app.db.projectMembers.splice(memberIndex, 1);
}

export function isLiveInviteForAccess(invite: ProjectInvite): boolean {
  return isLiveInvite(invite);
}
