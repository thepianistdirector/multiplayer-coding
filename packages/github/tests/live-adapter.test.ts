import { describe, expect, it, vi } from 'vitest';

import { createGitHubAdapter, createLiveGitHubAdapter, type GitHubAppClient, type GitHubPullRequest } from '../src/index.js';

const confirmedPull: GitHubPullRequest = {
  id: 81,
  nodeId: 'PR_81',
  number: 3,
  title: 'Work',
  body: 'Body\n\nTask: task_1\nRun: run_1',
  state: 'open',
  merged: false,
  mergedAt: null,
  draft: true,
  htmlUrl: 'https://github.com/octo/project/pull/3',
  author: { id: 7, nodeId: 'U_7', login: 'octo', htmlUrl: 'https://github.com/octo' },
  head: { ref: 'agent/work', sha: 'abc' },
  base: { ref: 'main', sha: 'def' },
};

function fakeClient(createDraftPullRequest = vi.fn(async () => confirmedPull)): GitHubAppClient {
  return {
    createInstallationToken: vi.fn(),
    listInstallationRepositories: vi.fn(),
    getRepositoryFacts: vi.fn(),
    getUserRepositoryPermission: vi.fn(),
    listPublicIssues: vi.fn(),
    getPublicIssue: vi.fn(),
    listPullRequests: vi.fn(async () => [confirmedPull]),
    listPullRequestReviews: vi.fn(),
    listCheckRuns: vi.fn(),
    listCheckSuites: vi.fn(),
    getCombinedStatus: vi.fn(),
    createDraftPullRequest,
    getPullRequest: vi.fn(),
    listPullRequestFiles: vi.fn(),
    createCheckRun: vi.fn(),
    updateCheckRun: vi.fn(),
  };
}

describe('live GitHub adapter', () => {
  it('rejects the legacy live flag instead of returning mock pull requests', () => {
    expect(() => createGitHubAdapter({ mode: 'live' })).toThrow('createLiveGitHubAdapter');
  });

  it('maps a draft only after the installation-scoped client confirms it', async () => {
    const create = vi.fn(async () => confirmedPull);
    const adapter = createLiveGitHubAdapter({
      client: fakeClient(create),
      webhookSecret: 'test-secret',
      resolveRepository: vi.fn(async () => ({ installationId: 99, repositoryId: '42', owner: 'octo', repository: 'project' })),
    });
    const result = await adapter.createDraftPullRequest({
      repositoryId: '42',
      repositoryName: 'octo/project',
      base: 'main',
      head: 'agent/work',
      title: 'Work',
      body: 'Body',
      taskId: 'task_1',
      runId: 'run_1',
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ installationId: 99, owner: 'octo', repository: 'project', body: 'Body\n\nTask: task_1\nRun: run_1' }));
    expect(result).toMatchObject({ id: 'PR_81', repositoryId: '42', number: 3, draft: true });
  });

  it('propagates a failed GitHub write and creates no fallback result', async () => {
    const create = vi.fn(async () => { throw new Error('GitHub unavailable'); });
    const adapter = createLiveGitHubAdapter({
      client: fakeClient(create),
      webhookSecret: 'test-secret',
      resolveRepository: async () => ({ installationId: 99, repositoryId: '42', owner: 'octo', repository: 'project' }),
    });
    await expect(adapter.createDraftPullRequest({ repositoryId: '42', repositoryName: 'octo/project', base: 'main', head: 'work', title: 'Work', body: 'Body', taskId: 'task_1', runId: 'run_1' })).rejects.toThrow('GitHub unavailable');
    expect(create).toHaveBeenCalledTimes(1);
  });
});
