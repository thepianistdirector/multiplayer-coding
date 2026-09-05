export interface GitHubInstallationCallback {
  installationId: number;
  setupAction: 'install' | 'update';
  state: string | null;
}

export interface ConnectedRepositoryFactsInput {
  repository: {
    id: number;
    nodeId: string;
    name: string;
    fullName: string;
    owner: { id: number; nodeId: string; login: string };
    private: boolean;
    htmlUrl: string;
    defaultBranch: string;
  };
  license: {
    key: string;
    name: string;
    spdxId: string | null;
    htmlUrl: string | null;
    path: string;
  } | null;
}

export interface ConnectedRepositoryFacts {
  repositoryId: number;
  repositoryNodeId: string;
  ownerId: number;
  ownerNodeId: string;
  ownerLogin: string;
  nameWithOwner: string;
  htmlUrl: string;
  defaultBranch: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  license: ConnectedRepositoryFactsInput['license'];
}

export function buildGitHubAppInstallUrl(appSlug: string, state?: string): string {
  const slug = appSlug.trim();
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(slug)) throw new Error('GitHub App slug is invalid');
  const url = new URL(`https://github.com/apps/${encodeURIComponent(slug)}/installations/new`);
  if (state !== undefined) {
    if (state.trim() === '') throw new Error('GitHub installation state is invalid');
    url.searchParams.set('state', state);
  }
  return url.toString();
}

export function parseGitHubInstallationCallback(searchParams: URLSearchParams): GitHubInstallationCallback {
  const rawId = searchParams.get('installation_id');
  const installationId = rawId && /^\d+$/.test(rawId) ? Number(rawId) : Number.NaN;
  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new Error('GitHub installation callback is missing a valid installation id');
  }
  const setupAction = searchParams.get('setup_action');
  if (setupAction !== 'install' && setupAction !== 'update') {
    throw new Error('GitHub installation callback has an unsupported setup action');
  }
  return { installationId, setupAction, state: searchParams.get('state') };
}

export function projectConnectedRepositoryFacts(input: ConnectedRepositoryFactsInput): ConnectedRepositoryFacts {
  return {
    repositoryId: input.repository.id,
    repositoryNodeId: input.repository.nodeId,
    ownerId: input.repository.owner.id,
    ownerNodeId: input.repository.owner.nodeId,
    ownerLogin: input.repository.owner.login,
    nameWithOwner: input.repository.fullName,
    htmlUrl: input.repository.htmlUrl,
    defaultBranch: input.repository.defaultBranch,
    visibility: input.repository.private ? 'PRIVATE' : 'PUBLIC',
    license: input.license,
  };
}
