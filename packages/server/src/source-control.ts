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
import { MultiplayerApp } from './app.js';
import type { CreateProjectFields } from './project-create.js';
import { applyFileProjectCreation, prepareFileProjectCreation } from './project-create.js';
import { attachFileProjectMedia, validateFileMediaSelection } from './project-media.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';

export const GITHUB_CONNECTION_TTL_MS = 10 * 60 * 1_000;
/**
 * How long the repository choices listed after a GitHub sign-in stay offered. The sign-in window above
 * stays short; a choice can live for a working session because using one rechecks the repository through
 * the installation-scoped App and the linked identity (verify, connect and create all do).
 */
export const GITHUB_REPOSITORY_CANDIDATE_TTL_MS = 24 * 60 * 60 * 1_000;

export type GitHubConnectionPurpose = 'identity' | 'project_creation' | 'project_connection';

/** Personal ownership uses the refreshed stable owner ID, never installation access or login text. */
export function isPersonallyOwnedRepository(
  repository: { private: boolean; owner: { id: number } },
  providerUserId: string,
): boolean {
  return String(repository.owner.id) === providerUserId;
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
  purpose: GitHubConnectionPurpose;
  identity: SourceControlIdentityRecord;
  candidates: GitHubRepositoryCandidateRecord[];
  expiresAt: number;
}

function inferredPurpose(
  projectSlug: string | null | undefined,
  explicit: GitHubConnectionPurpose | undefined,
): GitHubConnectionPurpose {
  const purpose = explicit ?? (projectSlug ? 'project_connection' : 'identity');
  if (purpose === 'project_connection' && !projectSlug) {
    throw new DomainError('INVALID_INPUT', 'Project connection requires a project');
  }
  if (purpose !== 'project_connection' && projectSlug) {
    throw new DomainError('INVALID_INPUT', 'This GitHub connection purpose cannot target a project');
  }
  return purpose;
}

function repositoryVisibility(repository: { private: boolean }): 'PUBLIC' | 'PRIVATE' {
  return repository.private ? 'PRIVATE' : 'PUBLIC';
}

type RepositoryFirstCreationIntent = NonNullable<GitHubRepositoryCandidateRecord['creationInput']>;

export function normalizeRepositoryFirstCreationIntent(
  project: CreateProjectFields,
  orderedMediaIds: string[] | undefined,
): RepositoryFirstCreationIntent {
  return {
    project: {
      name: project.name,
      slug: project.slug,
      tagline: project.tagline,
      descriptionMarkdown: project.descriptionMarkdown,
      visibility: project.visibility,
      kind: project.kind,
      licenseSpdx: project.licenseSpdx === undefined
        ? (project.kind === 'OPEN_SOURCE' ? 'MIT' : null)
        : project.licenseSpdx,
      organizationId: project.organizationId ?? null,
      category: project.category ?? 'tools',
    },
    orderedMediaIds: orderedMediaIds ?? [],
  };
}

export function sameRepositoryFirstCreationIntent(
  left: RepositoryFirstCreationIntent | null,
  right: RepositoryFirstCreationIntent,
): boolean {
  // PostgreSQL jsonb preserves values, not object-key insertion order.
  return left !== null && JSON.stringify(normalizeRepositoryFirstCreationIntent(
    left.project, left.orderedMediaIds,
  )) === JSON.stringify(normalizeRepositoryFirstCreationIntent(right.project, right.orderedMediaIds));
}

function completedFileCreation(
  app: MultiplayerApp,
  actorId: string,
  candidate: GitHubRepositoryCandidateRecord,
  intent: RepositoryFirstCreationIntent,
): { project: import('./models.js').Project; repository: ProjectRepositoryConnection } | null {
  if (!candidate.createdProjectId) return null;
  if (!sameRepositoryFirstCreationIntent(candidate.creationInput, intent)) {
    throw new DomainError('CONFLICT', 'This repository choice was already used for a different project');
  }
  const project = app.db.projects.find(
    (item) => item.id === candidate.createdProjectId && item.ownerUserId === actorId,
  );
  const repository = app.db.repositories.find((item) => item.projectId === candidate.createdProjectId);
  if (!project || !repository) {
    throw new DomainError('INVALID_STATE', 'The previously created project could not be recovered');
  }
  return { project: { ...project }, repository: { ...repository } };
}

function assertStableRepositoryCandidate(
  candidate: GitHubRepositoryCandidateRecord,
  repository: {
    id: number;
    nodeId: string;
    fullName: string;
    owner: { id: number; nodeId: string };
  },
): void {
  if (
    repository.id !== candidate.repositoryId ||
    repository.nodeId !== candidate.repositoryNodeId ||
    repository.fullName !== candidate.fullName ||
    repository.owner.id !== candidate.ownerId ||
    repository.owner.nodeId !== candidate.ownerNodeId
  ) {
    throw new DomainError('CONFLICT', 'GitHub repository identity changed');
  }
}

export function assertRepositoryVisibilityCompatible(
  projectVisibility: CreateProjectFields['visibility'],
  repository: { private: boolean },
): void {
  if (projectVisibility === 'PUBLIC' && repository.private) {
    throw new DomainError('INVALID_INPUT', 'Public projects require a public GitHub repository');
  }
}

function repositoryConnection(
  actorId: string,
  projectId: string,
  candidate: GitHubRepositoryCandidateRecord,
  facts: Awaited<ReturnType<Extract<GitHubConnectionAdapter, { mode: 'live' }>['appClient']['getRepositoryFacts']>>,
  at: number,
  existing?: ProjectRepositoryConnection,
): ProjectRepositoryConnection {
  return {
    id: existing?.id ?? createId('repo'),
    projectId,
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
    visibility: repositoryVisibility(facts.repository),
    licenseKey: facts.license?.key ?? null,
    licenseName: facts.license?.name ?? null,
    licenseSpdx: facts.license?.spdxId ?? null,
    licenseHtmlUrl: facts.license?.htmlUrl ?? null,
    licensePath: facts.license?.path ?? null,
    connectedByUserId: actorId,
    createdAt: existing?.createdAt ?? at,
    refreshedAt: at,
  };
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
  explicitPurpose?: GitHubConnectionPurpose,
): Promise<{ authorizationUrl: string; expiresAt: number }> {
  ownUser(app, actorId);
  const adapter = configured(app);
  const purpose = inferredPurpose(projectSlug, explicitPurpose);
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
    liveStateIds.has(item.connectionId) || item.createdProjectId !== null,
  );
  app.db.githubConnectionStates.push({
    id: createId('ghc'),
    stateHash: hashToken(state),
    userId: actorId,
    projectId: project?.id ?? null,
    purpose,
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
    state.purpose !== 'identity',
    input.signal,
  );

  if (state.consumedAt !== null || state.expiresAt <= now()) {
    throw new DomainError('INVALID_INPUT', 'GitHub connection state is invalid or expired');
  }
  const identity = linkedIdentity(app, actorId, githubUser, at);
  state.consumedAt = at;
  const expiresAt = at + GITHUB_REPOSITORY_CANDIDATE_TTL_MS;
  state.expiresAt = expiresAt;
  app.db.githubRepositoryCandidates = app.db.githubRepositoryCandidates.filter(
    (candidate) => candidate.connectionId !== state.id,
  );
  const candidates: GitHubRepositoryCandidateRecord[] = accessible
    .filter(({ repository }) => isPersonallyOwnedRepository(repository, String(githubUser.id)) && (project?.visibility !== 'PUBLIC' || !repository.private))
    .map(({ installationId, installationAccount, repository }) => ({
      id: createId('ghr'),
      connectionId: state.id,
      userId: actorId,
      projectId: project?.id ?? null,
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
      visibility: repositoryVisibility(repository),
      permissions: repository.permissions,
      expiresAt,
      createdProjectId: null,
      creationInput: null,
    }));
  app.db.githubRepositoryCandidates.push(...candidates);
  return {
    connectionId: state.id,
    projectSlug: project?.slug ?? null,
    purpose: state.purpose,
    identity,
    candidates: candidates
      .filter((candidate) => project !== null || !repositoryBacksAProject(app, candidate))
      .map((candidate) => ({ ...candidate })),
    expiresAt,
  };
}

export async function cancelGitHubRepositoryConnection(
  app: MultiplayerApp,
  actorId: string,
  stateToken: string,
): Promise<{ connectionId: string; projectSlug: string | null; purpose: GitHubConnectionPurpose }> {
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
  return { connectionId: state.id, projectSlug: project?.slug ?? null, purpose: state.purpose };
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

/** Reauthorization refreshes choices without deleting records needed by in-flight requests. */
export function latestGitHubRepositoryCandidates(
  candidates: GitHubRepositoryCandidateRecord[],
): GitHubRepositoryCandidateRecord[] {
  const latest = new Map<string, GitHubRepositoryCandidateRecord>();
  for (const candidate of candidates) {
    const key = `${candidate.installationId}:${candidate.repositoryId}`;
    const previous = latest.get(key);
    if (!previous || candidate.expiresAt > previous.expiresAt ||
      (candidate.expiresAt === previous.expiresAt && candidate.id > previous.id)) {
      latest.set(key, candidate);
    }
  }
  return [...latest.values()].sort((a, b) =>
    (a.fullName < b.fullName ? -1 : a.fullName > b.fullName ? 1 : 0) ||
    a.installationId - b.installationId,
  ).map((candidate) => ({ ...candidate }));
}

export async function listGitHubRepositoryCandidates(
  app: MultiplayerApp,
  actorId: string,
  projectSlug?: string | null,
): Promise<GitHubRepositoryCandidateRecord[]> {
  ownUser(app, actorId);
  const project = projectSlug ? await app.getProjectBySlug(projectSlug, actorId) : null;
  const at = now();
  return latestGitHubRepositoryCandidates(app.db.githubRepositoryCandidates
    .filter(
      (candidate) =>
        candidate.userId === actorId &&
        candidate.projectId === (project?.id ?? null) &&
        candidate.createdProjectId === null &&
        candidate.expiresAt > at &&
        (project !== null || !repositoryBacksAProject(app, candidate)),
    )
  );
}

/**
 * A new project is never offered a repository that already backs a project, whichever sign-in listed it.
 * A project's own picker keeps them, so it can reconnect its repository to refresh saved facts.
 */
function repositoryBacksAProject(app: MultiplayerApp, candidate: GitHubRepositoryCandidateRecord): boolean {
  return app.db.repositories.some(
    (repository) =>
      repository.provider === 'github' && repository.providerRepositoryId === String(candidate.repositoryId),
  );
}

export async function verifyGitHubRepositoryCandidate(
  app: MultiplayerApp,
  actorId: string,
  candidateId: string,
): Promise<GitHubRepositoryCandidateRecord> {
  ownUser(app, actorId);
  const candidate = app.db.githubRepositoryCandidates.find(
    (item) =>
      item.id === candidateId &&
      item.userId === actorId &&
      item.createdProjectId === null &&
      item.expiresAt > now(),
  );
  if (!candidate) {
    throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
  }
  const adapter = configured(app);
  const facts = await adapter.appClient.getRepositoryFacts(
    candidate.installationId,
    candidate.ownerLogin,
    candidate.name,
  );
  assertStableRepositoryCandidate(candidate, facts.repository);
  const identity = await getSourceControlIdentity(app, actorId);
  if (
    !identity ||
    !isPersonallyOwnedRepository(facts.repository, identity.providerUserId) ||
    facts.repository.owner.nodeId !== identity.providerNodeId
  ) {
    throw new DomainError('INVALID_INPUT', 'Choose a repository owned by your linked GitHub account. Organization repositories are not supported.');
  }
  if (candidate.projectId) {
    const project = projectForId(app, candidate.projectId);
    await app.requireView(actorId, project);
    assertRepositoryVisibilityCompatible(project.visibility, facts.repository);
  }
  if (candidate.expiresAt <= now() || candidate.createdProjectId !== null ||
      !app.db.githubRepositoryCandidates.includes(candidate)) {
    throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
  }
  return {
    ...candidate,
    defaultBranch: facts.repository.defaultBranch,
    htmlUrl: facts.repository.htmlUrl,
    visibility: repositoryVisibility(facts.repository),
  };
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
  return withTaskPublicationWrite(app, async () => {
    const currentProject = projectForId(app, project.id);
    await app.requireCap(actorId, currentProject, 'repo.connect');
    const currentCandidate = app.db.githubRepositoryCandidates.find(
      (item) => item.id === candidate.id && item.userId === actorId &&
        item.projectId === currentProject.id && item.expiresAt > now(),
    );
    if (!currentCandidate) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    assertStableRepositoryCandidate(currentCandidate, facts.repository);
    assertRepositoryVisibilityCompatible(currentProject.visibility, facts.repository);
    const identity = app.db.sourceControlIdentities.find(
      (item) => item.userId === actorId && item.provider === 'github',
    );
    if (
      !identity ||
      !isPersonallyOwnedRepository(facts.repository, identity.providerUserId) ||
      facts.repository.owner.nodeId !== identity.providerNodeId
    ) {
      throw new DomainError('INVALID_INPUT', 'Choose a repository owned by your linked GitHub account. Organization repositories are not supported.');
    }
    const existing = app.db.repositories.find((item) => item.projectId === currentProject.id);
    const connection = repositoryConnection(actorId, currentProject.id, currentCandidate, facts, now(), existing);
    if (existing) Object.assign(existing, connection);
    else app.db.repositories.push(connection);
    app.db.githubRepositoryCandidates = app.db.githubRepositoryCandidates.filter(
      (item) => item.id !== currentCandidate.id,
    );
    return { ...connection };
  });
}

export async function createProjectWithRepository(
  app: MultiplayerApp,
  actorId: string,
  input: {
    project: CreateProjectFields;
    repositoryCandidateId: string;
    orderedMediaIds?: string[];
  },
): Promise<{ project: import('./models.js').Project; repository: ProjectRepositoryConnection }> {
  ownUser(app, actorId);
  const intent = normalizeRepositoryFirstCreationIntent(input.project, input.orderedMediaIds);
  const candidate = app.db.githubRepositoryCandidates.find(
    (item) =>
      item.id === input.repositoryCandidateId &&
      item.userId === actorId &&
      item.projectId === null &&
      (item.createdProjectId !== null || item.expiresAt > now()),
  );
  if (!candidate) {
    throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
  }
  const completed = completedFileCreation(app, actorId, candidate, intent);
  if (completed) return completed;
  const adapter = configured(app);
  const facts = await adapter.appClient.getRepositoryFacts(
    candidate.installationId,
    candidate.ownerLogin,
    candidate.name,
  );
  assertStableRepositoryCandidate(candidate, facts.repository);
  assertRepositoryVisibilityCompatible(input.project.visibility, facts.repository);
  const identity = await getSourceControlIdentity(app, actorId);
  if (
    !identity ||
    !isPersonallyOwnedRepository(facts.repository, identity.providerUserId) ||
    facts.repository.owner.nodeId !== identity.providerNodeId
  ) {
    throw new DomainError('INVALID_INPUT', 'Choose a repository owned by your linked GitHub account. Organization repositories are not supported.');
  }
  const mediaIds = input.orderedMediaIds ?? [];
  const writer = taskPublicationPersistence(app);
  return withTaskPublicationWrite(app, async () => {
    const selectedCandidate = app.db.githubRepositoryCandidates.find(
      (item) => item.id === candidate.id && item.userId === actorId && item.projectId === null,
    );
    if (!selectedCandidate) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    const racedCompletion = completedFileCreation(app, actorId, selectedCandidate, intent);
    if (racedCompletion) return racedCompletion;
    const currentCandidate = app.db.githubRepositoryCandidates.find(
      (item) =>
        item.id === selectedCandidate.id &&
        item.userId === actorId &&
        item.projectId === null &&
        item.createdProjectId === null &&
        item.expiresAt > now(),
    );
    if (!currentCandidate) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    assertStableRepositoryCandidate(currentCandidate, facts.repository);
    assertRepositoryVisibilityCompatible(input.project.visibility, facts.repository);
    const currentIdentity = app.db.sourceControlIdentities.find(
      (item) => item.userId === actorId && item.provider === 'github',
    );
    if (
      !currentIdentity ||
      !isPersonallyOwnedRepository(facts.repository, currentIdentity.providerUserId) ||
      facts.repository.owner.nodeId !== currentIdentity.providerNodeId
    ) {
      throw new DomainError('INVALID_INPUT', 'Choose a repository owned by your linked GitHub account. Organization repositories are not supported.');
    }
    validateFileMediaSelection(app, actorId, mediaIds);
    const prepared = await prepareFileProjectCreation(app, actorId, input.project);
    const staged = new MultiplayerApp(structuredClone(app.db), app.adapters);
    const lengths = {
      projects: app.db.projects.length,
      projectMembers: app.db.projectMembers.length,
      projectMessageCounters: app.db.projectMessageCounters.length,
      projectMemberReadBaselines: app.db.projectMemberReadBaselines.length,
      grants: app.db.grants.length,
      creditAccounts: app.db.creditAccounts.length,
      channels: app.db.channels.length,
      audit: app.db.audit.length,
      repositories: app.db.repositories.length,
    };
    const project = applyFileProjectCreation(staged, actorId, input.project, prepared);
    const repository = repositoryConnection(actorId, project.id, currentCandidate, facts, now());
    staged.db.repositories.push(repository);
    attachFileProjectMedia(staged, actorId, project, mediaIds);
    const stagedCandidate = staged.db.githubRepositoryCandidates.find((item) => item.id === currentCandidate.id);
    if (!stagedCandidate) throw new DomainError('INVALID_STATE', 'Repository candidate staging failed');
    stagedCandidate.createdProjectId = project.id;
    stagedCandidate.creationInput = structuredClone(intent);
    let committed = false;
    const commit = () => {
      if (committed) return;
      app.db.projects.push(...structuredClone(staged.db.projects.slice(lengths.projects)));
      app.db.projectMembers.push(...structuredClone(staged.db.projectMembers.slice(lengths.projectMembers)));
      app.db.projectMessageCounters.push(...structuredClone(staged.db.projectMessageCounters.slice(lengths.projectMessageCounters)));
      app.db.projectMemberReadBaselines.push(...structuredClone(staged.db.projectMemberReadBaselines.slice(lengths.projectMemberReadBaselines)));
      app.db.grants.push(...structuredClone(staged.db.grants.slice(lengths.grants)));
      app.db.creditAccounts.push(...structuredClone(staged.db.creditAccounts.slice(lengths.creditAccounts)));
      app.db.channels.push(...structuredClone(staged.db.channels.slice(lengths.channels)));
      app.db.audit.push(...structuredClone(staged.db.audit.slice(lengths.audit)));
      app.db.repositories.push(...structuredClone(staged.db.repositories.slice(lengths.repositories)));
      for (const mediaId of mediaIds) {
        const next = staged.db.projectMedia.find((item) => item.id === mediaId);
        const current = app.db.projectMedia.find((item) => item.id === mediaId);
        if (next && current) Object.assign(current, structuredClone(next));
      }
      const liveCandidate = app.db.githubRepositoryCandidates.find((item) => item.id === currentCandidate.id);
      if (liveCandidate) Object.assign(liveCandidate, structuredClone(stagedCandidate));
      committed = true;
    };
    await writer(staged.db, commit);
    commit();
    return { project, repository: { ...repository } };
  });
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
