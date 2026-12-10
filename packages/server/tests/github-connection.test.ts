import type { GitHubAppClient, GitHubUserClient } from '@multiplayer/github';
import { DomainError } from '@multiplayer/domain';
import { describe, expect, it, vi } from 'vitest';
import { defaultAdapters } from '../src/app.js';
import {
  githubConnectionAdapterFromEnv,
  type GitHubConnectionAdapter,
} from '../src/source-control.js';
import { createSeededTestApp, ownerTestPool, testQuery } from './helpers/test-app.js';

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
    getUserRepositoryPermission: vi.fn(async () => null),
  } as unknown as GitHubAppClient;
  const adapter: GitHubConnectionAdapter = { mode: 'live', userClient, appClient };
  return { adapter, userClient, appClient };
}

const organization = { id: 8, nodeId: 'O_8', login: 'acme', htmlUrl: 'https://github.com/acme' };
const organizationRepository = {
  ...publicRepository,
  owner: organization,
  fullName: 'acme/neon-colony',
  htmlUrl: 'https://github.com/acme/neon-colony',
  permissions: { admin: true },
};
const notYours = {
  code: 'INVALID_INPUT',
  message: 'Choose a repository you own, or an organization repository where you are an admin.',
};

function organizationAdapter() {
  const fake = connectionAdapter();
  vi.mocked(fake.userClient.listInstallationRepositories).mockResolvedValue([
    { installationId: 99, installationAccount: organization, repository: organizationRepository },
  ]);
  vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({ repository: organizationRepository, license: null });
  return fake;
}

function stateFrom(authorizationUrl: string): string {
  const state = new URL(authorizationUrl).searchParams.get('state');
  if (!state) throw new Error('missing state');
  return state;
}

describe('GitHub repository connection', () => {
  it('offers repositories the linked user owns, and organization repositories only where they are an admin', async () => {
    const fake = connectionAdapter();
    const listed = (repository: Record<string, unknown>) => ({
      installationId: 100,
      installationAccount: organization,
      repository: { ...organizationRepository, ...repository },
    });
    vi.mocked(fake.userClient.listInstallationRepositories).mockResolvedValue([
      { installationId: 99, installationAccount: account, repository: publicRepository },
      { installationId: 99, installationAccount: account, repository: { ...publicRepository, id: 43, private: true } },
      listed({ id: 44 }),
      listed({ id: 45, permissions: { admin: false, maintain: true, push: true } }),
      listed({ id: 46, permissions: null }),
    ]);
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
    const begun = await app.beginGitHubRepositoryConnection('usr_bob', null, 'project_creation');
    const result = await app.completeGitHubRepositoryConnection('usr_bob', { state: stateFrom(begun.authorizationUrl), code: 'fixture-code' });
    expect(result.candidates.map((candidate) => [candidate.repositoryId, candidate.visibility]).sort()).toEqual([
      [42, 'PUBLIC'],
      [43, 'PRIVATE'],
      [44, 'PUBLIC'],
    ]);
    expect(result.identity.providerUserId).toBe('7');
  });

  it('connects an organization repository only while GitHub reports the linked user as its admin', async () => {
    const fake = organizationAdapter();
    const permission = vi.mocked(fake.appClient.getUserRepositoryPermission);
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
    const begun = await app.beginGitHubRepositoryConnection('usr_bob', 'neon-colony');
    const result = await app.completeGitHubRepositoryConnection('usr_bob', { state: stateFrom(begun.authorizationUrl), code: 'fixture-code' });
    const connect = () => app.connectGitHubRepository('usr_bob', { projectSlug: 'neon-colony', candidateId: result.candidates[0]!.id });

    // Demoted since the list was made.
    permission.mockResolvedValueOnce({ userId: 7, permission: 'write' });
    await expect(connect()).rejects.toMatchObject(notYours);
    // The linked login now belongs to someone else, who is an admin.
    permission.mockResolvedValueOnce({ userId: 900, permission: 'admin' });
    await expect(connect()).rejects.toMatchObject(notYours);
    // GitHub does not know the login.
    permission.mockResolvedValueOnce(null);
    await expect(connect()).rejects.toMatchObject(notYours);

    permission.mockResolvedValueOnce({ userId: 7, permission: 'admin' });
    await expect(connect()).resolves.toMatchObject({ ownerProviderId: '8', fullName: 'acme/neon-colony' });
    expect(permission).toHaveBeenLastCalledWith(99, organizationRepository.id, 'acme', 'neon-colony', 'octo');
  });

  it('creates a project from an organization repository for its admin and nobody else', async () => {
    const fake = organizationAdapter();
    const permission = vi.mocked(fake.appClient.getUserRepositoryPermission);
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
    const begun = await app.beginGitHubRepositoryConnection('usr_bob', null, 'project_creation');
    const result = await app.completeGitHubRepositoryConnection('usr_bob', { state: stateFrom(begun.authorizationUrl), code: 'fixture-code' });
    const candidateId = result.candidates[0]!.id;
    const create = () => app.createProjectWithRepository('usr_bob', {
      project: {
        name: 'Organization project', slug: 'organization-project', tagline: 'Fixture',
        descriptionMarkdown: 'A project tied to an organization repository',
        visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
      },
      repositoryCandidateId: candidateId,
    });

    await expect(app.verifyGitHubRepositoryCandidate('usr_bob', candidateId)).rejects.toMatchObject(notYours);
    await expect(create()).rejects.toMatchObject(notYours);

    permission.mockResolvedValue({ userId: 7, permission: 'admin' });
    await expect(app.verifyGitHubRepositoryCandidate('usr_bob', candidateId)).resolves.toMatchObject({ ownerLogin: 'acme' });
    await expect(create()).resolves.toMatchObject({ repository: { ownerProviderId: '8' } });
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
    const persisted = JSON.stringify((await ownerTestPool()!.query(`SELECT row_to_json(s) AS body FROM source_control_identities s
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

  it.each(['revoked role', 'expired choice', 'removed choice'] as const)('rechecks %s after delayed provider response without changing connection', async (changed) => {
    const fake = connectionAdapter();
    const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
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
    if (changed === 'revoked role') await testQuery("UPDATE project_members SET role = 'MEMBER' WHERE project_id = $1 AND user_id = 'usr_alice'", [project.id]);
    if (changed === 'expired choice') await testQuery('UPDATE github_repository_candidates SET expires_at = 1 WHERE id = $1', [selected.id]);
    if (changed === 'removed choice') await testQuery('DELETE FROM github_repository_candidates WHERE id = $1', [selected.id]);
    release({ repository: publicRepository, license: null });
    await expect(pending).rejects.toMatchObject({ code: changed === 'revoked role' ? 'FORBIDDEN' : 'INVALID_INPUT' });
    expect(await app.getProjectRepositoryConnection('neon-colony', 'usr_bob')).toEqual(before);
  });
});
