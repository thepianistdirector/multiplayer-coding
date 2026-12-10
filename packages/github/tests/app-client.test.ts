import { createVerify, generateKeyPairSync } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  GitHubApiError,
  createGitHubAppClient,
  createGitHubAppJwt,
  type GitHubHttpRequest,
  type GitHubHttpResponse,
} from '../src/app-client.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKey = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const actor = { id: 7, node_id: 'U_7', login: 'octo', html_url: 'https://github.com/octo' };
const repo = {
  id: 42,
  node_id: 'R_42',
  name: 'project',
  full_name: 'octo/project',
  owner: actor,
  private: false,
  html_url: 'https://github.com/octo/project',
  default_branch: 'main',
};
const pull = {
  id: 81,
  node_id: 'PR_81',
  number: 3,
  title: 'Draft work',
  body: 'Body',
  state: 'open',
  merged: false,
  draft: true,
  html_url: 'https://github.com/octo/project/pull/3',
  user: actor,
  head: { ref: 'agent/work', sha: 'abc' },
  base: { ref: 'main', sha: 'def' },
};
const token: GitHubHttpResponse = {
  status: 201,
  body: { token: 'installation-token', expires_at: '2026-09-05T10:00:00Z', repository_selection: 'selected', permissions: { metadata: 'read' } },
};

function queued(...responses: GitHubHttpResponse[]) {
  const requests: GitHubHttpRequest[] = [];
  const transport = vi.fn(async (request: GitHubHttpRequest) => {
    requests.push(request);
    const response = responses.shift();
    if (!response) throw new Error('Unexpected request');
    return response;
  });
  return { requests, transport };
}

function client(transport: ReturnType<typeof queued>['transport']) {
  return createGitHubAppClient({
    appId: 123,
    privateKey,
    userAgent: 'Tanduna test',
    apiBaseUrl: 'https://api.example.test',
    now: () => new Date('2026-09-05T09:00:00Z'),
    transport,
  });
}

describe('GitHub App client', () => {
  it('creates a short-lived RS256 app JWT with the stable app id', () => {
    const jwt = createGitHubAppJwt(123, privateKey, new Date('2026-09-05T09:00:00Z'));
    const [header, payload, signature] = jwt.split('.');
    expect(JSON.parse(Buffer.from(payload!, 'base64url').toString())).toEqual({
      iat: 1788598740,
      exp: 1788599340,
      iss: '123',
    });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${payload}`);
    verifier.end();
    expect(verifier.verify(keys.publicKey, Buffer.from(signature!, 'base64url'))).toBe(true);
  });

  it('uses an app JWT only to mint an installation token and paginates selected repositories', async () => {
    const fake = queued(
      token,
      { status: 200, headers: { link: '<https://api.example.test/installation/repositories?page=2>; rel="next"' }, body: { repositories: [repo] } },
      { status: 200, body: { repositories: [{ ...repo, id: 43, node_id: 'R_43', name: 'other', full_name: 'octo/other' }] } },
    );
    const repositories = await client(fake.transport).listInstallationRepositories(99);
    expect(repositories.map((item) => [item.id, item.nodeId, item.fullName])).toEqual([
      [42, 'R_42', 'octo/project'],
      [43, 'R_43', 'octo/other'],
    ]);
    expect(fake.requests.map((request) => request.url)).toEqual([
      'https://api.example.test/app/installations/99/access_tokens',
      'https://api.example.test/installation/repositories?per_page=100',
      'https://api.example.test/installation/repositories?page=2',
    ]);
    expect(fake.requests[0]?.headers.Authorization).toMatch(/^Bearer ey/);
    expect(fake.requests[1]?.headers.Authorization).toBe('Bearer installation-token');
    expect(fake.requests[1]?.headers['X-GitHub-Api-Version']).toBe('2026-03-10');
  });

  it('returns public repository and detected license facts without inferring eligibility', async () => {
    const fake = queued(
      token,
      { status: 200, body: repo },
      token,
      { status: 200, body: { license: { key: 'agpl-3.0', name: 'GNU AGPLv3', spdx_id: 'AGPL-3.0', url: 'ignored' }, html_url: 'https://github.com/octo/project/blob/main/LICENSE', path: 'LICENSE' } },
    );
    const facts = await client(fake.transport).getRepositoryFacts(99, 'octo', 'project');
    expect(facts.repository).toMatchObject({ id: 42, nodeId: 'R_42', private: false });
    expect(facts.license).toEqual({ key: 'agpl-3.0', name: 'GNU AGPLv3', spdxId: 'AGPL-3.0', htmlUrl: 'https://github.com/octo/project/blob/main/LICENSE', path: 'LICENSE' });
  });

  it('reads pulls, reviews, checks, and commit statuses with stable actor ids', async () => {
        const review = { id: 9, node_id: 'REV_9', state: 'APPROVED', body: '', commit_id: 'abc', submitted_at: '2026-09-05T09:10:00Z', html_url: 'https://github.com/octo/project/pull/3#review-9', user: actor };
    const check = { id: 11, node_id: 'CHK_11', name: 'test', status: 'completed', conclusion: 'success', html_url: 'https://github.com/check/11', started_at: null, completed_at: '2026-09-05T09:12:00Z' };
    const status = { id: 12, node_id: 'ST_12', state: 'success', context: 'ci', description: null, target_url: null, creator: actor };
    const fake = queued(
      token, { status: 200, body: [pull] },
      token, { status: 200, body: [review] },
      token, { status: 200, body: { check_runs: [check] } },
      token, { status: 200, body: { state: 'success', sha: 'abc', total_count: 1, statuses: [status] } },
    );
    const api = client(fake.transport);
    expect(await api.listPullRequests(99, 'octo', 'project')).toHaveLength(1);
    expect((await api.listPullRequestReviews(99, 'octo', 'project', 3))[0]?.state).toBe('APPROVED');
    expect((await api.listCheckRuns(99, 'octo', 'project', 'abc'))[0]?.conclusion).toBe('success');
    expect((await api.getCombinedStatus(99, 'octo', 'project', 'abc')).statuses[0]?.creator?.nodeId).toBe('U_7');
  });

  const rawIssue = { id: 1, node_id: 'I_1', number: 1, title: 'Plan', body: 'Do it.', state: 'open', html_url: 'https://github.com/octo/project/issues/1', user: actor, assignees: [], labels: [{ name: 'planning' }] };

  it('reads one page of open issues, without pull requests, with a token for that repository only', async () => {
    const fake = queued(
      token, { status: 200, body: repo },
      { status: 200, headers: { link: '<https://api.example.test/more>; rel="next"' }, body: [rawIssue, { ...rawIssue, id: 2, number: 2, pull_request: {} }, { ...rawIssue, id: 3, number: 3, body: null }] },
      { status: 200, body: repo },
    );
    const issues = await client(fake.transport).listPublicIssues(99, 42, 'octo', 'project');
    expect(issues?.map((item) => [item.number, item.body])).toEqual([[1, 'Do it.'], [3, '']]);
    expect(fake.requests.map((request) => request.url)).toEqual([
      'https://api.example.test/app/installations/99/access_tokens',
      'https://api.example.test/repos/octo/project',
      'https://api.example.test/repos/octo/project/issues?state=open&sort=updated&per_page=100',
      'https://api.example.test/repos/octo/project',
    ]);
    expect(JSON.parse(String(fake.requests[0]?.body))).toEqual({ repository_ids: [42] });
  });

  it('reads one issue, and answers null for a pull request, a closed issue or a missing number', async () => {
    const one = queued(token, { status: 200, body: repo }, { status: 200, body: rawIssue }, { status: 200, body: repo });
    expect((await client(one.transport).getPublicIssue(99, 42, 'octo', 'project', 1))?.title).toBe('Plan');
    expect(one.requests[2]?.url).toBe('https://api.example.test/repos/octo/project/issues/1');
    const pullRequest = queued(token, { status: 200, body: repo }, { status: 200, body: { ...rawIssue, pull_request: {} } }, { status: 200, body: repo });
    expect(await client(pullRequest.transport).getPublicIssue(99, 42, 'octo', 'project', 1)).toBeNull();
    const closed = queued(token, { status: 200, body: repo }, { status: 200, body: { ...rawIssue, state: 'closed' } }, { status: 200, body: repo });
    expect(await client(closed.transport).getPublicIssue(99, 42, 'octo', 'project', 1)).toBeNull();
    const missing = queued(token, { status: 200, body: repo }, { status: 404, body: { message: 'Not Found' } });
    expect(await client(missing.transport).getPublicIssue(99, 42, 'octo', 'project', 1)).toBeNull();
  });

  it.each([
    ['became private', { ...repo, private: true }],
    ['now belongs to another repository', { ...repo, id: 43 }],
    // GitHub redirects the old name of a renamed repository, so the id alone still matches.
    ['was renamed', { ...repo, name: 'renamed', full_name: 'octo/renamed' }],
  ])('reads no issues when the name %s', async (_label, found) => {
    const fake = queued(token, { status: 200, body: found });
    expect(await client(fake.transport).listPublicIssues(99, 42, 'octo', 'project')).toBeNull();
    expect(fake.requests).toHaveLength(2);
  });

  it('hands nothing on when the repository is made private while it is being read', async () => {
    const list = queued(token, { status: 200, body: repo }, { status: 200, body: [rawIssue] }, { status: 200, body: { ...repo, private: true } });
    expect(await client(list.transport).listPublicIssues(99, 42, 'octo', 'project')).toBeNull();
    const one = queued(token, { status: 200, body: repo }, { status: 200, body: rawIssue }, { status: 200, body: { ...repo, private: true } });
    expect(await client(one.transport).getPublicIssue(99, 42, 'octo', 'project', 1)).toBeNull();
  });

  it('paginates combined commit statuses with coherent root metadata', async () => {
    const commitStatus = (id: number) => ({
      id,
      node_id: `ST_${id}`,
      state: 'success',
      context: `ci/${id}`,
      description: null,
      target_url: null,
      creator: actor,
    });
    const firstPage = Array.from({ length: 100 }, (_, index) => commitStatus(index + 1));
    const fake = queued(
      token,
      {
        status: 200,
        headers: {
          link: '<https://api.example.test/repos/octo/project/commits/abc/status?per_page=100&page=2>; rel="next"',
        },
        body: { state: 'success', sha: 'abc', total_count: 101, statuses: firstPage },
      },
      {
        status: 200,
        body: { state: 'success', sha: 'abc', total_count: 101, statuses: [commitStatus(101)] },
      },
    );

    const combined = await client(fake.transport).getCombinedStatus(99, 'octo', 'project', 'abc');

    expect(combined).toMatchObject({ state: 'success', sha: 'abc', totalCount: 101 });
    expect(combined.statuses).toHaveLength(101);
    expect(combined.statuses.at(-1)).toMatchObject({ id: 101, context: 'ci/101' });
    expect(fake.requests.map((request) => request.url)).toEqual([
      'https://api.example.test/app/installations/99/access_tokens',
      'https://api.example.test/repos/octo/project/commits/abc/status?per_page=100',
      'https://api.example.test/repos/octo/project/commits/abc/status?per_page=100&page=2',
    ]);
  });

  it('accepts combined commit statuses without an optional creator', async () => {
    const status = {
      id: 12,
      node_id: 'ST_12',
      state: 'pending',
      context: 'ci',
      description: 'Waiting for CI',
      target_url: null,
    };
    const fake = queued(
      token,
      {
        status: 200,
        body: { state: 'pending', sha: 'abc', total_count: 1, statuses: [status] },
      },
    );

    const combined = await client(fake.transport).getCombinedStatus(99, 'octo', 'project', 'abc');

    expect(combined.statuses[0]).toMatchObject({ id: 12, state: 'pending', creator: null });
  });

  it('accepts waiting, requested, and pending check-run statuses', async () => {
    const checkRun = (id: number, status: 'waiting' | 'requested' | 'pending') => ({
      id,
      node_id: `CHK_${id}`,
      name: `check-${id}`,
      status,
      conclusion: null,
      html_url: null,
      started_at: null,
      completed_at: null,
    });
    const fake = queued(
      token,
      {
        status: 200,
        body: {
          check_runs: [checkRun(1, 'waiting'), checkRun(2, 'requested'), checkRun(3, 'pending')],
        },
      },
    );

    const checks = await client(fake.transport).listCheckRuns(99, 'octo', 'project', 'abc');

    expect(checks.map((check) => check.status)).toEqual(['waiting', 'requested', 'pending']);
  });

  it('requests draft creation once and returns only the confirmed GitHub response', async () => {
    const fake = queued(token, { status: 201, body: pull });
    const result = await client(fake.transport).createDraftPullRequest({
      installationId: 99,
      owner: 'octo',
      repository: 'project',
      base: 'main',
      head: 'agent/work',
      title: 'Draft work',
      body: 'Body',
    });
    expect(result).toMatchObject({ id: 81, nodeId: 'PR_81', number: 3, draft: true });
    expect(JSON.parse(fake.requests[1]!.body!)).toEqual({ title: 'Draft work', body: 'Body', head: 'agent/work', base: 'main', draft: true });
    expect(fake.transport).toHaveBeenCalledTimes(2);
  });

  it('reads what one user may do on a repository, and reads an unknown user as nothing', async () => {
    const user = { id: 7, node_id: 'U_7', login: 'octo', html_url: 'https://github.com/octo' };
    const known = queued(token, { status: 200, body: { permission: 'admin', role_name: 'admin', user } });
    await expect(client(known.transport).getUserRepositoryPermission(99, 42, 'acme', 'project', 'octo'))
      .resolves.toEqual({ userId: 7, permission: 'admin' });
    // The token reaches that repository id only, so a name that changed hands cannot answer for it.
    expect(JSON.parse(known.requests[0]!.body!)).toEqual({ repository_ids: [42] });
    expect(known.requests[1]?.url).toBe('https://api.example.test/repos/acme/project/collaborators/octo/permission');

    const unknown = queued(token, { status: 404, body: { message: 'Not Found' } });
    await expect(client(unknown.transport).getUserRepositoryPermission(99, 42, 'acme', 'project', 'gone')).resolves.toBeNull();

    const denied = queued(token, { status: 403, body: { message: 'denied' } });
    await expect(client(denied.transport).getUserRepositoryPermission(99, 42, 'acme', 'project', 'octo'))
      .rejects.toBeInstanceOf(GitHubApiError);
  });

  it('surfaces API and malformed responses without retrying or manufacturing data', async () => {
    const denied = queued(token, { status: 403, body: { message: 'denied' } });
    await expect(client(denied.transport).listPullRequests(99, 'octo', 'project')).rejects.toBeInstanceOf(GitHubApiError);
    expect(denied.transport).toHaveBeenCalledTimes(2);

    const malformed = queued(token, { status: 200, body: { unexpected: true } });
    await expect(client(malformed.transport).listPullRequests(99, 'octo', 'project')).rejects.toThrow('Malformed GitHub list response');
    expect(malformed.transport).toHaveBeenCalledTimes(2);
  });
});
