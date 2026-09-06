import type { GitHubAppClient, GitHubUserClient } from '@multiplayer/github';
import { DomainError } from '@multiplayer/domain';
import { describe, expect, it, vi } from 'vitest';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import {
  githubConnectionAdapterFromEnv,
  type GitHubConnectionAdapter,
} from '../src/source-control.js';
import { createSeededTestApp, ownerTestPool } from './helpers/test-app.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
async function createSeededFileApp(options?: Parameters<typeof createSeededTestApp>[0]): Promise<MultiplayerApp> {
  const app = await createSeededTestApp(options);
  if (!(app instanceof MultiplayerApp)) throw new Error('File fixture required');
  return app;
}

const account = { id: 7, nodeId: 'U_7', login: 'octo', htmlUrl: 'https://github.com/octo' };
const installation = {
  id: 99,
  account,
  repositorySelection: 'selected' as const,
  permissions: { contents: 'write' },
  targetType: 'User',
  htmlUrl: 'https://github.com/settings/installations/99',
  suspendedAt: null,
};
const publicRepository = {
  id: 42,
  nodeId: 'R_42',
  name: 'neon-colony',
  fullName: 'octo/neon-colony',
  owner: account,
  private: false,
  htmlUrl: 'https://github.com/octo/neon-colony',
  defaultBranch: 'main',
  permissions: { admin: false, maintain: true, push: true, pull: true },
};

function connectionAdapter(over: { privateFacts?: boolean } = {}) {
  const userClient: GitHubUserClient = {
    authorizationUrl: vi.fn((state) => `https://github.test/oauth?state=${encodeURIComponent(state)}`),
    exchangeCode: vi.fn(async () => ({
      accessToken: 'ghu_callback_only',
      tokenType: 'bearer',
      scope: [],
      expiresInSeconds: 28_800,
      refreshToken: 'ghr_callback_only',
      refreshTokenExpiresInSeconds: 15_897_600,
    })),
    getAuthenticatedUser: vi.fn(async () => ({
      id: 7,
      nodeId: 'U_7',
      login: 'octo',
      name: 'Octo Cat',
      avatarUrl: 'https://avatars.github.test/7',
      htmlUrl: 'https://github.com/octo',
    })),
    listInstallations: vi.fn(async () => [installation]),
    listInstallationRepositories: vi.fn(async () => [
      { installationId: 99, installationAccount: account, repository: publicRepository },
      {
        installationId: 99,
        installationAccount: account,
        repository: {
          ...publicRepository,
          id: 43,
          nodeId: 'R_43',
          name: 'private-project',
          fullName: 'octo/private-project',
          private: true,
        },
      },
    ]),
  };
  const appClient = {
    getRepositoryFacts: vi.fn(async () => ({
      repository: { ...publicRepository, private: over.privateFacts === true },
      license: {
        key: 'agpl-3.0',
        name: 'GNU Affero General Public License v3.0',
        spdxId: 'AGPL-3.0',
        htmlUrl: 'https://github.com/octo/neon-colony/blob/main/LICENSE',
        path: 'LICENSE',
      },
    })),
  } as unknown as GitHubAppClient;
  const adapter: GitHubConnectionAdapter = { mode: 'live', userClient, appClient };
  return { adapter, userClient, appClient };
}

function stateFrom(authorizationUrl: string): string {
  const state = new URL(authorizationUrl).searchParams.get('state');
  if (!state) throw new Error('missing state');
  return state;
}

describe('GitHub repository connection', () => {
  it('discovers public and private repositories personally owned by the linked GitHub user', async () => {
    const fake = connectionAdapter();
    vi.mocked(fake.userClient.listInstallationRepositories).mockResolvedValue([
      { installationId: 99, installationAccount: account, repository: publicRepository },
      { installationId: 99, installationAccount: account, repository: { ...publicRepository, id: 43, private: true } },
      { installationId: 99, installationAccount: account, repository: { ...publicRepository, id: 44, owner: { ...account, id: 8, login: 'organization' }, fullName: 'organization/repo', permissions: { admin: true } } },
      { installationId: 99, installationAccount: account, repository: { ...publicRepository, id: 45, owner: { ...account, id: 9 }, permissions: { admin: true } } },
    ]);
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
    const begun = await app.beginGitHubRepositoryConnection('usr_bob', null, 'project_creation');
    const result = await app.completeGitHubRepositoryConnection('usr_bob', { state: stateFrom(begun.authorizationUrl), code: 'fixture-code' });
    expect(result.candidates.map((candidate) => [candidate.repositoryId, candidate.visibility])).toEqual([
      [42, 'PUBLIC'],
      [43, 'PRIVATE'],
    ]);
    expect(result.identity.providerUserId).toBe('7');
  });

  it('rechecks refreshed personal ownership before saving a selected repository', async () => {
    const fake = connectionAdapter();
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
    const begun = await app.beginGitHubRepositoryConnection('usr_bob', 'neon-colony');
    const result = await app.completeGitHubRepositoryConnection('usr_bob', { state: stateFrom(begun.authorizationUrl), code: 'fixture-code' });
    const before = await app.getProjectRepositoryConnection('neon-colony', 'usr_bob');
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({ repository: { ...publicRepository, owner: { ...account, id: 8 } }, license: null });
    await expect(app.connectGitHubRepository('usr_bob', { projectSlug: 'neon-colony', candidateId: result.candidates[0]!.id })).rejects.toMatchObject({ code: 'CONFLICT', message: 'GitHub repository identity changed' });
    expect(await app.getProjectRepositoryConnection('neon-colony', 'usr_bob')).toEqual(before);
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({ repository: publicRepository, license: null });
    await expect(app.connectGitHubRepository('usr_bob', { projectSlug: 'neon-colony', candidateId: result.candidates[0]!.id })).resolves.toMatchObject({ ownerProviderId: '7', licenseSpdx: null });
  });

  it('is explicitly disabled by default and rejects incomplete live configuration', () => {
    expect(githubConnectionAdapterFromEnv({})).toEqual({ mode: 'disabled' });
    expect(() => githubConnectionAdapterFromEnv({ GITHUB_CONNECTION_MODE: 'live' })).toThrow(
      'GITHUB_CONNECTION_MODE=live requires',
    );
    const complete = {
      GITHUB_CONNECTION_MODE: 'live',
      GITHUB_APP_ID: '123',
      GITHUB_APP_PRIVATE_KEY: 'fixture-key',
      GITHUB_APP_CLIENT_ID: 'client-id',
      GITHUB_APP_CLIENT_SECRET: 'client-secret',
      GITHUB_APP_USER_AUTH_REDIRECT_URI:
        'https://tanduna.test/api/v1/github/connections/callback',
      GITHUB_APP_USER_AGENT: 'Tanduna test',
      GITHUB_APP_SLUG: 'tanduna-connect',
    };
    expect(() =>
      githubConnectionAdapterFromEnv({ ...complete, GITHUB_APP_SLUG: 'invalid slug' }),
    ).toThrow('GITHUB_APP_SLUG is invalid');
    expect(githubConnectionAdapterFromEnv(complete)).toMatchObject({ mode: 'live' });
  });

  it('links a signed-in contributor identity without requiring project access or discovering repositories', async () => {
    const fake = connectionAdapter();
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
    });
    const begun = await app.beginGitHubRepositoryConnection('usr_alice');
    const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
      state: stateFrom(begun.authorizationUrl),
      code: 'oauth-code',
    });

    expect(completed).toMatchObject({
      projectSlug: null,
      purpose: 'identity',
      identity: { userId: 'usr_alice', providerUserId: '7', providerNodeId: 'U_7', login: 'octo' },
      candidates: [],
    });
    expect(completed.connectionId).toMatch(/^ghc_/);
    expect(await app.getSourceControlIdentity('usr_alice')).toMatchObject({ login: 'octo' });
    expect(fake.userClient.listInstallations).not.toHaveBeenCalled();
    const persisted = app instanceof MultiplayerApp
      ? JSON.stringify(app.db)
      : JSON.stringify((await ownerTestPool()!.query(`SELECT row_to_json(s) AS body FROM source_control_identities s
          UNION ALL SELECT row_to_json(c) AS body FROM github_connection_states c
          UNION ALL SELECT row_to_json(r) AS body FROM github_repository_candidates r`)).rows);
    expect(persisted).not.toContain('ghu_callback_only');
    expect(persisted).not.toContain('ghr_callback_only');
  });

  it('requires repo.connect only for selection, intersects user and installation access, then refreshes public repository and license facts', async () => {
    const fake = connectionAdapter();
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
    });
    await expect(
      app.beginGitHubRepositoryConnection('usr_alice', 'neon-colony'),
    ).resolves.toMatchObject({ authorizationUrl: expect.stringContaining('state=') });

    const begun = await app.beginGitHubRepositoryConnection('usr_bob', 'neon-colony');
    const controller = new AbortController();
    const completed = await app.completeGitHubRepositoryConnection('usr_bob', {
      state: stateFrom(begun.authorizationUrl),
      code: 'oauth-code',
      signal: controller.signal,
    });
    expect(completed.projectSlug).toBe('neon-colony');
    expect(completed.candidates).toHaveLength(1);
    expect(completed.candidates[0]).toMatchObject({
      installationId: 99,
      repositoryId: 42,
      fullName: 'octo/neon-colony',
      permissions: { maintain: true, push: true, pull: true },
    });
    await expect(
      app.connectGitHubRepository('usr_alice', {
        projectSlug: 'neon-colony',
        candidateId: completed.candidates[0]!.id,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const connected = await app.connectGitHubRepository('usr_bob', {
      projectSlug: 'neon-colony',
      candidateId: completed.candidates[0]!.id,
    });
    expect(connected).toMatchObject({
      provider: 'github',
      installationId: 99,
      providerRepositoryId: '42',
      fullName: 'octo/neon-colony',
      visibility: 'PUBLIC',
      licenseSpdx: 'AGPL-3.0',
    });
    expect(await app.getProjectRepositoryConnection('neon-colony', null)).toEqual(connected);
    expect(fake.appClient.getRepositoryFacts).toHaveBeenCalledWith(
      99,
      'octo',
      'neon-colony',
    );
    expect(fake.userClient.exchangeCode).toHaveBeenCalledWith('oauth-code', controller.signal);
    expect(fake.userClient.getAuthenticatedUser).toHaveBeenCalledWith(
      'ghu_callback_only',
      controller.signal,
    );
    expect(fake.userClient.listInstallations).toHaveBeenCalledWith(
      'ghu_callback_only',
      controller.signal,
    );
    expect(fake.userClient.listInstallationRepositories).toHaveBeenCalledWith(
      'ghu_callback_only',
      installation,
      controller.signal,
    );
  });

  it('consumes an explicitly cancelled connection without calling GitHub', async () => {
    const fake = connectionAdapter();
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
    });
    const begun = await app.beginGitHubRepositoryConnection('usr_alice');
    const state = stateFrom(begun.authorizationUrl);
    await expect(app.cancelGitHubRepositoryConnection('usr_alice', state)).resolves.toMatchObject({
      projectSlug: null,
      purpose: 'identity',
    });
    await expect(
      app.completeGitHubRepositoryConnection('usr_alice', { state, code: 'oauth-code' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(fake.userClient.exchangeCode).not.toHaveBeenCalled();
  });

  it('rejects replayed callbacks and a private repository for a public project', async () => {
    const fake = connectionAdapter({ privateFacts: true });
    const app = await createSeededTestApp({
      adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
    });
    const begun = await app.beginGitHubRepositoryConnection('usr_bob', 'neon-colony');
    const input = { state: stateFrom(begun.authorizationUrl), code: 'oauth-code' };
    const completed = await app.completeGitHubRepositoryConnection('usr_bob', input);
    await expect(app.completeGitHubRepositoryConnection('usr_bob', input)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(
      app.connectGitHubRepository('usr_bob', {
        projectSlug: 'neon-colony',
        candidateId: completed.candidates[0]!.id,
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<DomainError>>({
        code: 'INVALID_INPUT',
        message: 'Public projects require a public GitHub repository',
      }),
    );
    expect(await app.getProjectRepositoryConnection('neon-colony', null)).toBeNull();
  });

  describe.skipIf(process.env.TEST_PG === '1')('file fixture atomicity', () => {
  it.each(['revoked role', 'expired choice', 'removed choice'] as const)('rechecks %s after delayed provider response without changing connection', async (changed) => {
    const fake = connectionAdapter();
    const app = await createSeededFileApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
    const project = await app.getProjectBySlug('neon-colony', 'usr_bob');
    const invite = await app.inviteToProject('usr_bob', project.id, 'alice@local.test', 'MAINTAINER');
    await app.acceptInvite('usr_alice', invite.token);
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', 'neon-colony');
    const result = await app.completeGitHubRepositoryConnection('usr_alice', { state: stateFrom(begun.authorizationUrl), code: 'fixture-code' });
    const selected = result.candidates[0]!;
    const before = await app.getProjectRepositoryConnection('neon-colony', 'usr_bob');
    let entered!: () => void, release!: (value: { repository: typeof publicRepository; license: null }) => void;
    const pendingProvider = new Promise<void>((resolve) => { entered = resolve; });
    vi.mocked(fake.appClient.getRepositoryFacts).mockImplementationOnce(() => {
      entered(); return new Promise((resolve) => { release = resolve; });
    });
    const pending = app.connectGitHubRepository('usr_alice', { projectSlug: 'neon-colony', candidateId: selected.id });
    await pendingProvider;
    if (changed === 'revoked role') app.db.projectMembers.find((row) => row.projectId === project.id && row.userId === 'usr_alice')!.role = 'MEMBER';
    if (changed === 'expired choice') app.db.githubRepositoryCandidates.find((row) => row.id === selected.id)!.expiresAt = Date.now() - 1;
    if (changed === 'removed choice') app.db.githubRepositoryCandidates = app.db.githubRepositoryCandidates.filter((row) => row.id !== selected.id);
    release({ repository: publicRepository, license: null });
    await expect(pending).rejects.toMatchObject({ code: changed === 'revoked role' ? 'FORBIDDEN' : 'INVALID_INPUT' });
    expect(await app.getProjectRepositoryConnection('neon-colony', 'usr_bob')).toEqual(before);
  });

  it('creates a project and repository together, consumes the candidate, and accepts private repositories only for non-public projects', async () => {
    const fake = connectionAdapter();
    const app = await createSeededFileApp({
      adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
    });
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', null, 'project_creation');
    const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
      state: stateFrom(begun.authorizationUrl),
      code: 'oauth-code',
    });
    expect(completed).toMatchObject({ purpose: 'project_creation', projectSlug: null });
    expect(completed.candidates).toHaveLength(2);
    const privateCandidate = completed.candidates.find((candidate) => candidate.visibility === 'PRIVATE')!;
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({
      repository: {
        ...publicRepository,
        id: 43,
        nodeId: 'R_43',
        name: 'private-project',
        fullName: 'octo/private-project',
        private: true,
      },
      license: null,
    });

    const before = app.db.projects.length;
    await expect(app.createProjectWithRepository('usr_alice', {
      project: {
        name: 'Public cannot hide its source',
        slug: 'public-private-source',
        tagline: 'Rejected before mutation',
        descriptionMarkdown: 'Fixture',
        visibility: 'PUBLIC',
        kind: 'OPEN_SOURCE',
      },
      repositoryCandidateId: privateCandidate.id,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(app.db.projects).toHaveLength(before);

    const creationInput: Parameters<MultiplayerApp['createProjectWithRepository']>[1] = {
      project: {
        name: 'Private source project',
        slug: 'private-source-project',
        tagline: 'Created with source',
        descriptionMarkdown: 'Fixture',
        visibility: 'PRIVATE',
        kind: 'PRIVATE_COMMERCIAL',
      },
      repositoryCandidateId: privateCandidate.id,
    };
    const created = await app.createProjectWithRepository('usr_alice', creationInput);
    expect(created.repository).toMatchObject({
      projectId: created.project.id,
      visibility: 'PRIVATE',
      fullName: 'octo/private-project',
    });
    expect(app.db.githubRepositoryCandidates.find((candidate) => candidate.id === privateCandidate.id)).toMatchObject({
      createdProjectId: created.project.id,
    });
    const recovered = await app.createProjectWithRepository('usr_alice', creationInput);
    expect(recovered).toEqual(created);
    expect(app.db.projects.filter((project) => project.slug === creationInput.project.slug)).toHaveLength(1);
    await expect(app.createProjectWithRepository('usr_alice', {
      project: {
        name: 'Candidate replay',
        slug: 'candidate-replay',
        tagline: 'Rejected replay',
        descriptionMarkdown: 'Fixture',
        visibility: 'PRIVATE',
        kind: 'PRIVATE_COMMERCIAL',
      },
      repositoryCandidateId: privateCandidate.id,
    })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(app.db.projects.some((project) => project.slug === 'candidate-replay')).toBe(false);
  });

  it('creates zero project side effects for wrong actor, expiry, provider failure, or a changed linked identity', async () => {
    const fake = connectionAdapter();
    const app = await createSeededFileApp({
      adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
    });
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', null, 'project_creation');
    const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
      state: stateFrom(begun.authorizationUrl),
      code: 'oauth-code',
    });
    const candidate = completed.candidates.find((item) => item.visibility === 'PUBLIC')!;
    const project = (slug: string) => ({
      name: slug,
      slug,
      tagline: 'Repository first',
      descriptionMarkdown: 'Fixture',
      visibility: 'PUBLIC' as const,
      kind: 'OPEN_SOURCE' as const,
    });
    const counts = () => ({
      projects: app.db.projects.length,
      members: app.db.projectMembers.length,
      channels: app.db.channels.length,
      repositories: app.db.repositories.length,
      credits: app.db.creditAccounts.length,
      grants: app.db.grants.length,
    });
    const before = counts();

    await expect(app.createProjectWithRepository('usr_bob', {
      project: project('wrong-actor-project'),
      repositoryCandidateId: candidate.id,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(counts()).toEqual(before);

    const stored = app.db.githubRepositoryCandidates.find((item) => item.id === candidate.id)!;
    stored.expiresAt = Date.now() - 1;
    await expect(app.createProjectWithRepository('usr_alice', {
      project: project('expired-project'),
      repositoryCandidateId: candidate.id,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(counts()).toEqual(before);
    stored.expiresAt = Date.now() + 60_000;

    vi.mocked(fake.appClient.getRepositoryFacts).mockRejectedValueOnce(new Error('provider unavailable'));
    await expect(app.createProjectWithRepository('usr_alice', {
      project: project('provider-failure-project'),
      repositoryCandidateId: candidate.id,
    })).rejects.toThrow('provider unavailable');
    expect(counts()).toEqual(before);

    app.db.sourceControlIdentities.find((identity) => identity.userId === 'usr_alice')!.providerNodeId = 'U_changed';
    await expect(app.createProjectWithRepository('usr_alice', {
      project: project('changed-identity-project'),
      repositoryCandidateId: candidate.id,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(counts()).toEqual(before);
  });

  it('does not promote staged project, repository, or candidate consumption when file persistence fails', async () => {
    const fake = connectionAdapter();
    const app = await createSeededFileApp({
      adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
    });
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', null, 'project_creation');
    const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
      state: stateFrom(begun.authorizationUrl),
      code: 'oauth-code',
    });
    const candidate = completed.candidates.find((item) => item.visibility === 'PUBLIC')!;
    const before = {
      projects: app.db.projects.length,
      repositories: app.db.repositories.length,
      members: app.db.projectMembers.length,
      channels: app.db.channels.length,
      candidate: structuredClone(app.db.githubRepositoryCandidates.find((item) => item.id === candidate.id)),
    };
    registerTaskPublicationPersistence(app, async () => {
      throw new Error('fixture persistence failed');
    });
    await expect(app.createProjectWithRepository('usr_alice', {
      project: {
        name: 'Persistence failure',
        slug: 'persistence-failure',
        tagline: 'Must remain staged',
        descriptionMarkdown: 'Fixture',
        visibility: 'PUBLIC',
        kind: 'OPEN_SOURCE',
      },
      repositoryCandidateId: candidate.id,
    })).rejects.toThrow('fixture persistence failed');
    expect(app.db.projects).toHaveLength(before.projects);
    expect(app.db.repositories).toHaveLength(before.repositories);
    expect(app.db.projectMembers).toHaveLength(before.members);
    expect(app.db.channels).toHaveLength(before.channels);
    expect(app.db.githubRepositoryCandidates.find((item) => item.id === candidate.id)).toEqual(before.candidate);
  });
  });
});
