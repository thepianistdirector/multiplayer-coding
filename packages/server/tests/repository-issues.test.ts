import type { GitHubAppClient } from '@multiplayer/github';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectRepositoryConnection } from '../src/index.js';
import { createTestApp, insertTestRow, testQuery, type TestApp } from './helpers/test-app.js';

const issue = {
  id: 1, nodeId: 'I_1', number: 7, title: 'Empty files crash the parser', body: 'Steps:\r\n1. Open an empty file.',
  state: 'open' as const, htmlUrl: 'https://github.com/octo/parser/issues/7', author: null, assignees: [], labels: [],
};
const read = { number: 7, title: issue.title, body: issue.body, url: issue.htmlUrl };

describe('issues of the connected repository', () => {
  let app: TestApp;
  let projectId: string;
  const listPublicIssues = vi.fn();
  const getPublicIssue = vi.fn();

  async function connect(overrides: Partial<ProjectRepositoryConnection> = {}) {
    await insertTestRow('repositories', {
      id: 'repo_issues', projectId, provider: 'github', installationId: 11, providerRepositoryId: '42',
      repositoryNodeId: 'R_42', ownerProviderId: '7', ownerNodeId: 'U_7', ownerLogin: 'octo', name: 'parser',
      fullName: 'octo/parser', htmlUrl: 'https://github.com/octo/parser', defaultBranch: 'main', visibility: 'PUBLIC',
      licenseKey: 'mit', licenseName: 'MIT', licenseSpdx: 'MIT', licenseHtmlUrl: null, licensePath: 'LICENSE',
      connectedByUserId: 'owner', createdAt: 1, refreshedAt: 1, ...overrides,
    });
  }

  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'stranger'])
      await app.createSeedUser({ id, email: `${id}@issues.test`, username: `issues_${id}`, displayName: id, password: 'password123' });
    const project = await app.createSeedProject('owner', {
      name: 'Parser', slug: 'parser', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
    });
    projectId = project.id;
    await app.joinCommunity('member', projectId);
    listPublicIssues.mockReset().mockResolvedValue([issue]);
    getPublicIssue.mockReset().mockResolvedValue(issue);
    app.adapters.githubConnection = {
      mode: 'live', userClient: {} as never, appClient: { listPublicIssues, getPublicIssue } as unknown as GitHubAppClient,
    };
  });

  it('lets a maintainer list and read them through the repository’s own installation', async () => {
    await connect();
    await expect(app.listRepositoryIssues('owner', 'parser')).resolves.toEqual([read]);
    await expect(app.getRepositoryIssue('owner', 'parser', 7)).resolves.toEqual(read);
    expect(listPublicIssues).toHaveBeenCalledExactlyOnceWith(11, 42, 'octo', 'parser');
    expect(getPublicIssue).toHaveBeenCalledExactlyOnceWith(11, 42, 'octo', 'parser', 7);
  });

  it.each(['member', 'stranger'])('refuses a %s without asking GitHub', async (actor) => {
    await connect();
    await expect(app.listRepositoryIssues(actor, 'parser')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.getRepositoryIssue(actor, 'parser', 7)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(listPublicIssues).not.toHaveBeenCalled();
    expect(getPublicIssue).not.toHaveBeenCalled();
  });

  it('says why when there is no public repository to read', async () => {
    await expect(app.listRepositoryIssues('owner', 'parser')).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringContaining('Connect') });
    await connect({ visibility: 'PRIVATE' });
    await expect(app.listRepositoryIssues('owner', 'parser')).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringContaining('public') });
    expect(listPublicIssues).not.toHaveBeenCalled();
    // GitHub's own answer wins over the saved visibility.
    await testQuery("UPDATE repositories SET visibility = 'PUBLIC'");
    listPublicIssues.mockResolvedValue(null);
    await expect(app.listRepositoryIssues('owner', 'parser')).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringContaining('public') });
  });

  it('reports a missing issue, and a GitHub failure without its details', async () => {
    await connect();
    getPublicIssue.mockResolvedValue(null);
    await expect(app.getRepositoryIssue('owner', 'parser', 9)).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringContaining('#9') });
    listPublicIssues.mockRejectedValue(new Error('installation token 403: private detail'));
    await expect(app.listRepositoryIssues('owner', 'parser')).rejects.toMatchObject({ code: 'INVALID_STATE', message: 'GitHub did not answer. Try again in a moment.' });
  });
});
