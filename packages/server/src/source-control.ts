import {
  createGitHubAppClient,
  createGitHubUserClient,
  type GitHubAppClient,
  type GitHubAuthenticatedUser,
  type GitHubUserClient,
} from '@multiplayer/github';
import { DomainError } from '@multiplayer/domain';
import { hashToken, randomToken } from './auth/tokens.js';
import { createId, now } from './ids.js';
import type {
  GitHubRepositoryCandidateRecord,
  ProjectRepositoryConnection,
  SourceControlIdentityRecord,
} from './models.js';
import type { MultiplayerApp } from './app.js';

export const GITHUB_CONNECTION_TTL_MS = 10 * 60 * 1_000;

/** Personal ownership uses the refreshed stable owner ID, never installation access or login text. */
export function isPersonallyOwnedPublicRepository(
  repository: { private: boolean; owner: { id: number } },
  providerUserId: string,
): boolean {
  return !repository.private && String(repository.owner.id) === providerUserId;
}

export type GitHubConnectionAdapter =
  | { mode: 'disabled' }
  | { mode: 'live'; userClient: GitHubUserClient; appClient: GitHubAppClient };

export interface LiveGitHubConnectionOptions {
  appId: string;
  privateKey: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  userAgent: string;
}

export interface GitHubConnectionCompletion {
  connectionId: string;
  projectSlug: string | null;
  identity: SourceControlIdentityRecord;
  candidates: GitHubRepositoryCandidateRecord[];
  expiresAt: number;
}

export function createDisabledGitHubConnectionAdapter(): GitHubConnectionAdapter {
  return { mode: 'disabled' };
}

export function createLiveGitHubConnectionAdapter(
  options: LiveGitHubConnectionOptions,
): GitHubConnectionAdapter {
  return {
    mode: 'live',
    userClient: createGitHubUserClient({
      clientId: options.clientId,
      clientSecret: options.clientSecret,
      redirectUri: options.redirectUri,
      userAgent: options.userAgent,
    }),
    appClient: createGitHubAppClient({
      appId: options.appId,
      privateKey: options.privateKey,
      userAgent: options.userAgent,
    }),
  };
}

export function githubConnectionAdapterFromEnv(
  env: NodeJS.Dict<string> = process.env,
): GitHubConnectionAdapter {
  const mode = env.GITHUB_CONNECTION_MODE?.trim() || 'disabled';
  if (mode === 'disabled') return createDisabledGitHubConnectionAdapter();
  if (mode !== 'live') {
    throw new Error('GITHUB_CONNECTION_MODE must be disabled or live');
  }
  const names = [
    'GITHUB_APP_ID',
    'GITHUB_APP_PRIVATE_KEY',
    'GITHUB_APP_CLIENT_ID',
    'GITHUB_APP_CLIENT_SECRET',
    'GITHUB_APP_USER_AUTH_REDIRECT_URI',
    'GITHUB_APP_USER_AGENT',
    'GITHUB_APP_SLUG',
  ] as const;
  const values = Object.fromEntries(names.map((name) => [name, env[name]?.trim() ?? ''])) as Record<
    (typeof names)[number],
    string
  >;
  const missing = names.filter((name) => values[name] === '');
  if (missing.length > 0) {
    throw new Error(`GITHUB_CONNECTION_MODE=live requires ${missing.join(', ')}`);
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(values.GITHUB_APP_SLUG)) {
    throw new Error('GITHUB_APP_SLUG is invalid');
  }
  return createLiveGitHubConnectionAdapter({
    appId: values.GITHUB_APP_ID,
    privateKey: values.GITHUB_APP_PRIVATE_KEY.replaceAll('\\n', '\n'),
    clientId: values.GITHUB_APP_CLIENT_ID,
    clientSecret: values.GITHUB_APP_CLIENT_SECRET,
    redirectUri: values.GITHUB_APP_USER_AUTH_REDIRECT_URI,
    userAgent: values.GITHUB_APP_USER_AGENT,
  });
}

function configured(app: MultiplayerApp): Extract<GitHubConnectionAdapter, { mode: 'live' }> {
  return requireLiveGitHubConnectionAdapter(app.adapters.githubConnection);
}

export function requireLiveGitHubConnectionAdapter(
  adapter: GitHubConnectionAdapter,
): Extract<GitHubConnectionAdapter, { mode: 'live' }> {
  if (adapter.mode !== 'live') {
    throw new DomainError('INVALID_STATE', 'GitHub repository connection is not configured');
  }
  return adapter;
}

export async function exchangeGitHubConnection(
  adapter: Extract<GitHubConnectionAdapter, { mode: 'live' }>,
  code: string,
  includeRepositories: boolean,
  signal?: AbortSignal,
) {
  const token = await adapter.userClient.exchangeCode(code, signal);
  const githubUser = await adapter.userClient.getAuthenticatedUser(token.accessToken, signal);
  if (!includeRepositories) return { githubUser, accessible: [] };
  const installations = await adapter.userClient.listInstallations(token.accessToken, signal);
  const accessible = (
    await Promise.all(
      installations
        .filter((installation) => installation.suspendedAt === null)
        .map((installation) =>
          adapter.userClient.listInstallationRepositories(token.accessToken, installation, signal),
        ),
    )
  ).flat();
  return { githubUser, accessible };
}

function ownUser(app: MultiplayerApp, userId: string): void {
  if (!app.db.users.some((user) => user.id === userId)) {
    throw new DomainError('UNAUTHORIZED', 'Sign in required');
  }
}

function projectForId(app: MultiplayerApp, projectId: string) {
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
  return project;
}

function linkedIdentity(
  app: MultiplayerApp,
  userId: string,
  githubUser: GitHubAuthenticatedUser,
  at: number,
): SourceControlIdentityRecord {
  const claimed = app.db.sourceControlIdentities.find(
    (identity) =>
      identity.provider === 'github' && identity.providerUserId === String(githubUser.id),
  );
  if (claimed && claimed.userId !== userId) {
    throw new DomainError('CONFLICT', 'GitHub account is already linked');
  }
  const existing = app.db.sourceControlIdentities.find(
    (identity) => identity.provider === 'github' && identity.userId === userId,
  );
  if (existing && existing.providerUserId !== String(githubUser.id)) {
    throw new DomainError('CONFLICT', 'A different GitHub account is already linked');
  }
  if (existing) {
    existing.providerNodeId = githubUser.nodeId;
    existing.login = githubUser.login;
    existing.refreshedAt = at;
    return { ...existing };
  }
  const identity: SourceControlIdentityRecord = {
    id: createId('sci'),
    userId,
    provider: 'github',
    providerUserId: String(githubUser.id),
    providerNodeId: githubUser.nodeId,
    login: githubUser.login,
    createdAt: at,
    refreshedAt: at,
  };
  app.db.sourceControlIdentities.push(identity);
  return { ...identity };
}

export async function beginGitHubRepositoryConnection(
  app: MultiplayerApp,
  actorId: string,
  projectSlug?: string | null,
): Promise<{ authorizationUrl: string; expiresAt: number }> {
  ownUser(app, actorId);
  const adapter = configured(app);
  const project = projectSlug ? await app.getProjectBySlug(projectSlug, actorId) : null;
  const state = randomToken('ghc');
  const createdAt = now();
  const expiresAt = createdAt + GITHUB_CONNECTION_TTL_MS;
  const liveStateIds = new Set(
    app.db.githubConnectionStates
      .filter((item) => item.expiresAt > createdAt)
      .map((item) => item.id),
  );
  app.db.githubConnectionStates = app.db.githubConnectionStates.filter((item) =>
    liveStateIds.has(item.id),
  );
  app.db.githubRepositoryCandidates = app.db.githubRepositoryCandidates.filter((item) =>
    liveStateIds.has(item.connectionId),
  );
  app.db.githubConnectionStates.push({
    id: createId('ghc'),
    stateHash: hashToken(state),
    userId: actorId,
    projectId: project?.id ?? null,
    createdAt,
    expiresAt,
    consumedAt: null,
  });
  return { authorizationUrl: adapter.userClient.authorizationUrl(state), expiresAt };
}

export async function completeGitHubRepositoryConnection(
  app: MultiplayerApp,
  actorId: string,
  input: { state: string; code: string; signal?: AbortSignal },
): Promise<GitHubConnectionCompletion> {
  ownUser(app, actorId);
  const adapter = configured(app);
  const state = app.db.githubConnectionStates.find(
    (item) => item.stateHash === hashToken(input.state),
  );
  const at = now();
  if (!state || state.userId !== actorId || state.consumedAt !== null || state.expiresAt <= at) {
    throw new DomainError('INVALID_INPUT', 'GitHub connection state is invalid or expired');
  }
  const project = state.projectId ? projectForId(app, state.projectId) : null;
  if (project) await app.requireView(actorId, project);

  const { githubUser, accessible } = await exchangeGitHubConnection(
    adapter,
    input.code,
    project !== null,
    input.signal,
  );

  if (state.consumedAt !== null || state.expiresAt <= now()) {
    throw new DomainError('INVALID_INPUT', 'GitHub connection state is invalid or expired');
  }
  const identity = linkedIdentity(app, actorId, githubUser, at);
  state.consumedAt = at;
  const expiresAt = at + GITHUB_CONNECTION_TTL_MS;
  state.expiresAt = expiresAt;
  app.db.githubRepositoryCandidates = app.db.githubRepositoryCandidates.filter(
    (candidate) => candidate.connectionId !== state.id,
  );
  const candidates: GitHubRepositoryCandidateRecord[] = accessible
    .filter(({ repository }) => isPersonallyOwnedPublicRepository(repository, String(githubUser.id)))
    .map(({ installationId, installationAccount, repository }) => ({
      id: createId('ghr'),
      connectionId: state.id,
      userId: actorId,
      projectId: project!.id,
      installationId,
      installationAccountId: installationAccount.id,
      installationAccountNodeId: installationAccount.nodeId,
      installationAccountLogin: installationAccount.login,
      repositoryId: repository.id,
      repositoryNodeId: repository.nodeId,
      name: repository.name,
      fullName: repository.fullName,
      ownerId: repository.owner.id,
      ownerNodeId: repository.owner.nodeId,
      ownerLogin: repository.owner.login,
      htmlUrl: repository.htmlUrl,
      defaultBranch: repository.defaultBranch,
      permissions: repository.permissions,
      expiresAt,
    }));
  app.db.githubRepositoryCandidates.push(...candidates);
  return {
    connectionId: state.id,
    projectSlug: project?.slug ?? null,
    identity,
    candidates: candidates.map((candidate) => ({ ...candidate })),
    expiresAt,
  };
}

export async function cancelGitHubRepositoryConnection(
  app: MultiplayerApp,
  actorId: string,
  stateToken: string,
): Promise<{ connectionId: string; projectSlug: string | null }> {
  ownUser(app, actorId);
  const state = app.db.githubConnectionStates.find(
    (item) => item.stateHash === hashToken(stateToken),
  );
  const cancelledAt = now();
  if (!state || state.userId !== actorId || state.consumedAt !== null || state.expiresAt <= cancelledAt) {
    throw new DomainError('INVALID_INPUT', 'GitHub connection state is invalid or expired');
  }
  const project = state.projectId ? projectForId(app, state.projectId) : null;
  state.consumedAt = cancelledAt;
  return { connectionId: state.id, projectSlug: project?.slug ?? null };
}

export async function getSourceControlIdentity(
  app: MultiplayerApp,
  actorId: string,
): Promise<SourceControlIdentityRecord | null> {
  ownUser(app, actorId);
  const identity = app.db.sourceControlIdentities.find(
    (item) => item.userId === actorId && item.provider === 'github',
  );
  return identity ? { ...identity } : null;
}

export async function listGitHubRepositoryCandidates(
  app: MultiplayerApp,
  actorId: string,
  projectSlug: string,
): Promise<GitHubRepositoryCandidateRecord[]> {
  ownUser(app, actorId);
  const project = await app.getProjectBySlug(projectSlug, actorId);
  const at = now();
  return app.db.githubRepositoryCandidates
    .filter(
      (candidate) =>
        candidate.userId === actorId &&
        candidate.projectId === project.id &&
        candidate.expiresAt > at,
    )
    .map((candidate) => ({ ...candidate }));
}

export async function connectGitHubRepository(
  app: MultiplayerApp,
  actorId: string,
  input: { projectSlug: string; candidateId: string },
): Promise<ProjectRepositoryConnection> {
  ownUser(app, actorId);
  const adapter = configured(app);
  const project = await app.getProjectBySlug(input.projectSlug, actorId);
  await app.requireCap(actorId, project, 'repo.connect');
  const candidate = app.db.githubRepositoryCandidates.find(
    (item) =>
      item.id === input.candidateId &&
      item.userId === actorId &&
      item.projectId === project.id &&
      item.expiresAt > now(),
  );
  if (!candidate) throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
  const facts = await adapter.appClient.getRepositoryFacts(
    candidate.installationId,
    candidate.ownerLogin,
    candidate.name,
  );
  if (
    facts.repository.id !== candidate.repositoryId ||
    facts.repository.nodeId !== candidate.repositoryNodeId ||
    facts.repository.fullName !== candidate.fullName
  ) {
    throw new DomainError('CONFLICT', 'GitHub repository identity changed');
  }
  if (facts.repository.private) {
    throw new DomainError('INVALID_INPUT', 'Only public GitHub repositories can be connected');
  }
  const identity = await getSourceControlIdentity(app, actorId);
  if (!identity || !isPersonallyOwnedPublicRepository(facts.repository, identity.providerUserId)) {
    throw new DomainError('INVALID_INPUT', 'Choose a public repository owned by your linked GitHub account. Organization repositories are not supported.');
  }
  const at = now();
  const existing = app.db.repositories.find((item) => item.projectId === project.id);
  const connection: ProjectRepositoryConnection = {
    id: existing?.id ?? createId('repo'),
    projectId: project.id,
    provider: 'github',
    installationId: candidate.installationId,
    providerRepositoryId: String(facts.repository.id),
    repositoryNodeId: facts.repository.nodeId,
    ownerProviderId: String(facts.repository.owner.id),
    ownerNodeId: facts.repository.owner.nodeId,
    ownerLogin: facts.repository.owner.login,
    name: facts.repository.name,
    fullName: facts.repository.fullName,
    htmlUrl: facts.repository.htmlUrl,
    defaultBranch: facts.repository.defaultBranch,
    visibility: 'PUBLIC',
    licenseKey: facts.license?.key ?? null,
    licenseName: facts.license?.name ?? null,
    licenseSpdx: facts.license?.spdxId ?? null,
    licenseHtmlUrl: facts.license?.htmlUrl ?? null,
    licensePath: facts.license?.path ?? null,
    connectedByUserId: actorId,
    createdAt: existing?.createdAt ?? at,
    refreshedAt: at,
  };
  if (existing) Object.assign(existing, connection);
  else app.db.repositories.push(connection);
  return { ...connection };
}

export async function getProjectRepositoryConnection(
  app: MultiplayerApp,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectRepositoryConnection | null> {
  const project = await app.getProjectBySlug(projectSlug, viewerId);
  const connection = app.db.repositories.find((item) => item.projectId === project.id);
  return connection ? { ...connection } : null;
}
