import type { GitHubAppClient, GitHubUserClient } from '@multiplayer/github';
import { DomainError } from '@multiplayer/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import {
  githubConnectionAdapterFromEnv,
  type GitHubConnectionAdapter,
} from '../src/source-control.js';
import { createSeededTestApp, ownerTestPool } from './helpers/test-app.js';

import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';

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


afterEach(() => vi.restoreAllMocks());

const projectFields = {
  name: 'Repository first', slug: 'repository-first', tagline: 'Fixture',
  descriptionMarkdown: 'A project tied to its repository',
  visibility: 'PUBLIC' as const, kind: 'OPEN_SOURCE' as const,
};
async function creationFixture() {
  const fake = connectionAdapter();
  const app = await createSeededTestApp({ adapters: { ...defaultAdapters(), githubConnection: fake.adapter } });
  const begun = await app.beginGitHubRepositoryConnection('usr_alice', null, 'project_creation');
  const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
    state: stateFrom(begun.authorizationUrl), code: 'fixture-code',
  });
  const candidate = completed.candidates.find((item) => item.repositoryId === 42)!;
  return { app, fake, candidate, input: { project: projectFields, repositoryCandidateId: candidate.id } };
}
describe('repository-first project creation across storage backends', () => {
  it('commits channel history metadata with a repository-created project', async () => {
    const { app, input } = await creationFixture();
    const created = await app.createProjectWithRepository('usr_alice', input);
    const channel = (await app.loadProjectWorkspace(created.project.slug, 'usr_alice')).channels[0]!.id;
    expect((await app.readChannelHistory(created.project.slug, channel, 'usr_alice')).readState).toMatchObject({ readThrough: 0, observedArrivalCeiling: 0, unreadCount: 0 });
    const message = await app.postMessage('usr_alice', channel, 'First project message', 'history-creation');
    expect((await app.readChannelHistory(created.project.slug, channel, 'usr_alice')).messages).toMatchObject([{ id: message.id, arrivalPosition: 1 }]);
  });

  it('reauthorization lists each repository once using the refreshed choice and preserves earlier request replay', async () => {
    const { app, candidate, input } = await creationFixture();
    vi.spyOn(Date, 'now').mockReturnValue(candidate.expiresAt - 500_000);
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', null, 'project_creation');
    const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
      state: stateFrom(begun.authorizationUrl), code: 'second-fixture-code',
    });
    const refreshed = completed.candidates.find((item) => item.repositoryId === 42)!;
    expect(refreshed.id).not.toBe(candidate.id);
    expect(refreshed.expiresAt).toBeGreaterThan(candidate.expiresAt);
    const listed = await app.listGitHubRepositoryCandidates('usr_alice');
    expect(listed).toHaveLength(2);
    expect(listed.filter((item) => item.repositoryId === 42)).toEqual([refreshed]);
    expect(await app.listGitHubRepositoryCandidates('usr_bob')).toEqual([]);
    const created = await app.createProjectWithRepository('usr_alice', input);
    expect(await app.createProjectWithRepository('usr_alice', input)).toEqual(created);
  });
  it('keeps repository choices for a working session, well past the ten-minute sign-in window', async () => {
    const { app, candidate } = await creationFixture();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 60 * 60 * 1_000);
    expect((await app.listGitHubRepositoryCandidates('usr_alice')).map((item) => item.id)).toContain(candidate.id);
  });
  it('never offers a repository that already backs a project, even after reauthorization', async () => {
    const { app, input } = await creationFixture();
    await app.createProjectWithRepository('usr_alice', input);
    expect((await app.listGitHubRepositoryCandidates('usr_alice')).map((item) => item.repositoryId)).toEqual([43]);
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', null, 'project_creation');
    const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
      state: stateFrom(begun.authorizationUrl), code: 'after-creation-code',
    });
    expect(completed.candidates.map((item) => item.repositoryId)).toEqual([43]);
    expect((await app.listGitHubRepositoryCandidates('usr_alice')).map((item) => item.repositoryId)).toEqual([43]);
  });
  it('still offers a project its own connected repository, so it can reconnect it', async () => {
    const { app, input } = await creationFixture();
    const created = await app.createProjectWithRepository('usr_alice', input);
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', created.project.slug, 'project_connection');
    const completed = await app.completeGitHubRepositoryConnection('usr_alice', {
      state: stateFrom(begun.authorizationUrl), code: 'reconnect-code',
    });
    expect(completed.candidates.map((item) => item.repositoryId)).toEqual([42]);
    expect((await app.listGitHubRepositoryCandidates('usr_alice', created.project.slug)).map((item) => item.repositoryId)).toEqual([42]);
  });
  it.skipIf(process.env.TEST_PG !== '1')('keeps hiding a used repository after the owner can no longer see its project', async () => {
    const { app, input } = await creationFixture();
    const created = await app.createProjectWithRepository('usr_alice', input);
    const owner = ownerTestPool()!;
    await owner.query("UPDATE projects SET visibility = 'PRIVATE' WHERE id = $1", [created.project.id]);
    await owner.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [created.project.id, 'usr_alice']);
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', null, 'project_creation');
    await app.completeGitHubRepositoryConnection('usr_alice', { state: stateFrom(begun.authorizationUrl), code: 'after-leaving-code' });
    expect((await app.listGitHubRepositoryCandidates('usr_alice')).map((item) => item.repositoryId)).toEqual([43]);
  });
  it('replays the same completed input after expiry without a second provider call or project', async () => {
    const { app, fake, candidate, input } = await creationFixture();
    const created = await app.createProjectWithRepository('usr_alice', input);
    vi.spyOn(Date, 'now').mockReturnValue(candidate.expiresAt + 1);
    const replay = await app.createProjectWithRepository('usr_alice', input);
    expect(replay).toEqual(created);
    expect(fake.appClient.getRepositoryFacts).toHaveBeenCalledTimes(1);
    expect((await app.searchProjects('usr_alice')).filter((item) => item.slug === projectFields.slug)).toHaveLength(1);
    await expect(app.createProjectWithRepository('usr_alice', {
      ...input, project: { ...input.project, tagline: 'Changed intent' },
    })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('concurrent identical requests create one durable project and return the same result', async () => {
    const { app, input } = await creationFixture();
    const [first, second] = await Promise.all([
      app.createProjectWithRepository('usr_alice', input),
      app.createProjectWithRepository('usr_alice', input),
    ]);
    expect(second).toEqual(first);
    expect((await app.searchProjects('usr_alice')).filter((item) => item.slug === projectFields.slug)).toHaveLength(1);
  });
  it('provider failure leaves no project and permits an ordinary retry', async () => {
    const { app, fake, input } = await creationFixture();
    vi.mocked(fake.appClient.getRepositoryFacts).mockRejectedValueOnce(new Error('provider unavailable'));
    await expect(app.createProjectWithRepository('usr_alice', input)).rejects.toThrow('provider unavailable');
    expect((await app.searchProjects('usr_alice')).some((item) => item.slug === projectFields.slug)).toBe(false);
    await expect(app.createProjectWithRepository('usr_alice', input)).resolves.toMatchObject({ project: { slug: projectFields.slug } });
  });
  it('wrong actor and expired unused candidates leave no project', async () => {
    const { app, fake, input, candidate } = await creationFixture();
    await expect(app.createProjectWithRepository('usr_bob', input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    vi.spyOn(Date, 'now').mockReturnValue(candidate.expiresAt + 1);
    await expect(app.createProjectWithRepository('usr_alice', input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(fake.appClient.getRepositoryFacts).not.toHaveBeenCalled();
    expect((await app.searchProjects('usr_alice')).some((item) => item.slug === projectFields.slug)).toBe(false);
  });
  it('public repository becoming private blocks final creation with no side effects', async () => {
    const { app, fake, input } = await creationFixture();
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({ repository: { ...publicRepository, private: true }, license: null });
    await expect(app.createProjectWithRepository('usr_alice', input)).rejects.toMatchObject({ code: 'INVALID_INPUT', message: 'Public projects require a public GitHub repository' });
    expect((await app.searchProjects('usr_alice')).some((item) => item.slug === projectFields.slug)).toBe(false);
  });
  it('failed media attachment rolls the project and repository back and leaves the candidate reusable', async () => {
    const { app, input } = await creationFixture();
    await expect(app.createProjectWithRepository('usr_alice', { ...input, orderedMediaIds: ['missing-staged-image'] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await app.searchProjects('usr_alice')).some((item) => item.slug === projectFields.slug)).toBe(false);
    await expect(app.createProjectWithRepository('usr_alice', input)).resolves.toMatchObject({ project: { slug: projectFields.slug } });
  });
  it('verifies through the App before details and rechecks refreshed facts on final create', async () => {
    const { app, fake, candidate, input } = await creationFixture();
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({ repository: { ...publicRepository, defaultBranch: 'trunk' }, license: null });
    const verified = await app.verifyGitHubRepositoryCandidate('usr_alice', candidate.id);
    expect(verified).toMatchObject({ defaultBranch: 'trunk', visibility: 'PUBLIC' });
    expect((await app.searchProjects('usr_alice')).some((item) => item.slug === projectFields.slug)).toBe(false);
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({ repository: { ...publicRepository, private: true }, license: null });
    await expect(app.createProjectWithRepository('usr_alice', input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(fake.appClient.getRepositoryFacts).toHaveBeenCalledTimes(2);
  });
  it('does not report verification success if the candidate expires during the App request', async () => {
    const { app, fake, candidate } = await creationFixture();
    vi.mocked(fake.appClient.getRepositoryFacts).mockImplementationOnce(async () => {
      vi.spyOn(Date, 'now').mockReturnValue(candidate.expiresAt + 1);
      return { repository: publicRepository, license: null };
    });
    await expect(app.verifyGitHubRepositoryCandidate('usr_alice', candidate.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('verification provider errors and identity changes remain recoverable without creating a project', async () => {
    const { app, fake, candidate } = await creationFixture();
    vi.mocked(fake.appClient.getRepositoryFacts).mockRejectedValueOnce(new Error('provider unavailable'));
    await expect(app.verifyGitHubRepositoryCandidate('usr_alice', candidate.id)).rejects.toThrow('provider unavailable');
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValueOnce({ repository: { ...publicRepository, owner: { ...account, id: 999 } }, license: null });
    await expect(app.verifyGitHubRepositoryCandidate('usr_alice', candidate.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(app.verifyGitHubRepositoryCandidate('usr_bob', candidate.id)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.verifyGitHubRepositoryCandidate('usr_alice', candidate.id)).resolves.toMatchObject({ id: candidate.id });
  });
  it('slug collision rolls back repository creation and permits a new slug with the same unused choice', async () => {
    const { app, input } = await creationFixture();
    await expect(app.createProjectWithRepository('usr_alice', { ...input, project: { ...input.project, slug: 'neon-colony' } })).rejects.toMatchObject({ code: 'CONFLICT', message: 'Project slug taken' });
    await expect(app.createProjectWithRepository('usr_alice', input)).resolves.toMatchObject({ project: { slug: projectFields.slug } });
  });
  it('allows a private owned repository for an authorized private project without public enumeration', async () => {
    const { app, fake, input } = await creationFixture();
    vi.mocked(fake.appClient.getRepositoryFacts).mockResolvedValue({ repository: { ...publicRepository, private: true }, license: null });
    const created = await app.createProjectWithRepository('usr_alice', {
      ...input, project: { ...input.project, visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' },
    });
    expect(created.repository.visibility).toBe('PRIVATE');
    expect((await app.searchProjects(null)).some((item) => item.id === created.project.id)).toBe(false);
    expect(await app.getProjectRepositoryConnection(projectFields.slug, 'usr_alice')).toMatchObject({ visibility: 'PRIVATE' });
  });

  it('requires repo.connect and permits a maintainer without consuming a denied choice', async () => {
    const { app, fake } = await creationFixture();
    const begun = await app.beginGitHubRepositoryConnection('usr_alice', 'neon-colony');
    const result = await app.completeGitHubRepositoryConnection('usr_alice', { state: stateFrom(begun.authorizationUrl), code: 'fixture-code' });
    const selection = { projectSlug: 'neon-colony', candidateId: result.candidates[0]!.id };
    await expect(app.connectGitHubRepository('usr_alice', selection)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(fake.appClient.getRepositoryFacts).not.toHaveBeenCalled();
    const project = await app.getProjectBySlug('neon-colony', 'usr_bob');
    const invite = await app.inviteToProject('usr_bob', project.id, 'alice@local.test', 'MAINTAINER');
    await app.acceptInvite('usr_alice', invite.token);
    await expect(app.connectGitHubRepository('usr_alice', selection)).resolves.toMatchObject({ fullName: 'octo/neon-colony' });
    expect(await app.getProjectRepositoryConnection('neon-colony', null)).toMatchObject({ fullName: 'octo/neon-colony' });
  });

});
