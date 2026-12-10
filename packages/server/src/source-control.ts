import { createGitHubAppClient, createGitHubUserClient, type GitHubAppClient, type GitHubUserClient } from '@multiplayer/github';
import { DomainError } from '@multiplayer/domain';
import type { GitHubRepositoryCandidateRecord, SourceControlIdentityRecord } from './models.js';
import type { CreateProjectFields } from './project-create.js';

export const GITHUB_CONNECTION_TTL_MS = 10 * 60 * 1_000;
/**
 * How long the repository choices listed after a GitHub sign-in stay offered. The sign-in window above
 * stays short; a choice can live for a working session because using one rechecks the repository through
 * the installation-scoped App and the linked identity (verify, connect and create all do).
 */
export const GITHUB_REPOSITORY_CANDIDATE_TTL_MS = 24 * 60 * 60 * 1_000;

export type GitHubConnectionPurpose = 'identity' | 'project_creation' | 'project_connection';

export const REPOSITORY_NOT_ADMINISTERED =
  'Choose a repository you own, or an organization repository where you are an admin.';

/** Personal ownership uses the refreshed stable owner ID, never installation access or login text. */
export function isPersonallyOwnedRepository(
  repository: { owner: { id: number } },
  providerUserId: string,
): boolean {
  return String(repository.owner.id) === providerUserId;
}

/**
 * The linked GitHub account may connect a repository it owns, or one where GitHub says right now that it is
 * an admin (a listed choice can be a day old). The user ID is compared, never the login alone, because a
 * login can be renamed and then taken by someone else. Returns the user ID that passed.
 */
export async function requireRepositoryAdmin(
  appClient: GitHubAppClient,
  installationId: number,
  identity: SourceControlIdentityRecord | null,
  repository: { id: number; name: string; owner: { id: number; nodeId: string; login: string } },
): Promise<string> {
  if (identity) {
    const owns = isPersonallyOwnedRepository(repository, identity.providerUserId)
      && repository.owner.nodeId === identity.providerNodeId;
    if (owns) return identity.providerUserId;
    const access = await appClient.getUserRepositoryPermission(
      installationId, repository.id, repository.owner.login, repository.name, identity.login,
    );
    if (access?.permission === 'admin' && String(access.userId) === identity.providerUserId) {
      return identity.providerUserId;
    }
  }
  throw new DomainError('INVALID_INPUT', REPOSITORY_NOT_ADMINISTERED);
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

/** An issue of a project's repository, as a maintainer turns it into a quest. */
export interface RepositoryIssue {
  number: number;
  title: string;
  body: string;
  url: string;
}

export interface GitHubConnectionCompletion {
  connectionId: string;
  projectSlug: string | null;
  purpose: GitHubConnectionPurpose;
  identity: SourceControlIdentityRecord;
  candidates: GitHubRepositoryCandidateRecord[];
  expiresAt: number;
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

export function assertRepositoryVisibilityCompatible(
  projectVisibility: CreateProjectFields['visibility'],
  repository: { private: boolean },
): void {
  if (projectVisibility === 'PUBLIC' && repository.private) {
    throw new DomainError('INVALID_INPUT', 'Public projects require a public GitHub repository');
  }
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
