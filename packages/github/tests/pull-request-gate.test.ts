import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  createGitHubAppClient,
  createGitHubPullRequestGate,
  createMockPullRequestGate,
  gateCheckExternalId,
  gateTriggerFromWebhook,
  type GitHubHttpRequest,
  type GitHubHttpResponse,
} from '../src/index.js';

const OWN = 'Tanduna Gauntlet';
const HEAD = 'a'.repeat(40);
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKey = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const actor = { id: 7, node_id: 'U_7', login: 'octo', html_url: 'https://github.com/octo' };
const token: GitHubHttpResponse = {
  status: 201,
  body: { token: 'installation-token', expires_at: '2026-12-07T10:00:00Z', repository_selection: 'selected', permissions: { checks: 'write' } },
};
const pull = {
  id: 81,
  node_id: 'PR_81',
  number: 3,
  title: 'Quest work',
  body: null,
  state: 'open',
  merged: false,
  draft: false,
  html_url: 'https://github.com/octo/project/pull/3',
  user: actor,
  head: { ref: 'quest/tsk_abcdef12', sha: HEAD },
  base: { ref: 'main', sha: 'b'.repeat(40) },
};
const OWN_APP = 1;
const checkRun = (id: number, name: string, status = 'completed', conclusion: string | null = 'success', appId: number | null = null, externalId: string | null = null) => ({
  id,
  node_id: `CR_${id}`,
  name,
  status,
  conclusion,
  html_url: null,
  started_at: null,
  completed_at: null,
  ...(appId === null ? {} : { app: { id: appId, slug: `app-${appId}` } }),
  external_id: externalId,
});

function queued(...responses: GitHubHttpResponse[]) {
  const requests: GitHubHttpRequest[] = [];
  const transport = vi.fn(async (request: GitHubHttpRequest) => {
    requests.push(request);
    const response = responses.shift();
    if (!response) throw new Error(`Unexpected request ${request.method} ${request.url}`);
    return response;
  });
  const client = createGitHubAppClient({ appId: 1, privateKey, userAgent: 'Tanduna test', apiBaseUrl: 'https://api.example.test', transport });
  return { requests, client };
}

const repo = { installationId: 99, fullName: 'octo/project', providerRepositoryId: '42' };

describe('gate webhook triggers', () => {
  const repository = { id: 42 };
  it('re-evaluates a pull request on the actions that change its contract', () => {
    for (const action of ['opened', 'reopened', 'synchronize', 'edited', 'ready_for_review', 'converted_to_draft']) {
      expect(gateTriggerFromWebhook('pull_request', { action, number: 3, repository, pull_request: { head: { sha: HEAD, ref: 'quest/tsk_abcdef12' }, body: null } }, OWN)).toEqual({
        providerRepositoryId: '42',
        pullNumbers: [3],
        headSha: HEAD,
        closed: false,
        link: { headRef: 'quest/tsk_abcdef12', body: '', authorProviderUserId: '', insider: false },
        rerun: false,
      });
    }
    const author = (user: Record<string, unknown>, association: string) =>
      gateTriggerFromWebhook('pull_request', { action: 'opened', number: 3, repository, pull_request: { head: { sha: HEAD, ref: 'fix' }, user, author_association: association } }, OWN)?.link;
    expect(author({ id: 900, login: 'drive-by', type: 'User' }, 'CONTRIBUTOR')).toMatchObject({ authorProviderUserId: '900', insider: false });
    for (const association of ['OWNER', 'MEMBER', 'COLLABORATOR']) expect(author({ id: 7, login: 'ana', type: 'User' }, association)?.insider).toBe(true);
    expect(author({ id: 1, login: 'dependabot[bot]', type: 'Bot' }, 'NONE')?.insider).toBe(true);
    // Only the dependency and release bots are let through: a coding agent's bot account is an outsider.
    expect(author({ id: 2, login: 'some-agent[bot]', type: 'Bot' }, 'NONE')?.insider).toBe(false);
    expect(gateTriggerFromWebhook('pull_request', { action: 'closed', number: 3, repository }, OWN)?.closed).toBe(true);
    // An edit to a pull request that is already closed is still about a closed one.
    expect(gateTriggerFromWebhook('pull_request', { action: 'edited', number: 3, repository, pull_request: { state: 'closed' } }, OWN)?.closed).toBe(true);
    expect(gateTriggerFromWebhook('pull_request', { action: 'labeled', number: 3, repository }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('pull_request', { action: 'opened', number: 3 }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('pull_request', { action: 'opened', number: -1, repository }, OWN)).toBeNull();
  });

  it('follows CI completion and ignores its own check run except a re-run request', () => {
    expect(gateTriggerFromWebhook('check_run', { action: 'completed', repository, check_run: { name: 'test', head_sha: HEAD, pull_requests: [] } }, OWN)).toMatchObject({ pullNumbers: [], headSha: HEAD, rerun: false });
    expect(gateTriggerFromWebhook('check_run', { action: 'created', repository, check_run: { name: OWN, head_sha: HEAD, pull_requests: [{ number: 3 }] } }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('check_run', { action: 'completed', repository, check_run: { name: OWN, head_sha: HEAD, pull_requests: [{ number: 3 }] } }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('check_run', { action: 'rerequested', repository, check_run: { name: OWN, head_sha: HEAD, pull_requests: [{ number: 3 }] } }, OWN)).toMatchObject({ pullNumbers: [3], rerun: true });
    expect(gateTriggerFromWebhook('check_run', { action: 'rerequested', repository, check_run: { name: 'test', head_sha: HEAD } }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('status', { state: 'failure', sha: HEAD, repository }, OWN)).toMatchObject({ pullNumbers: [], headSha: HEAD, rerun: false });
    expect(gateTriggerFromWebhook('status', { state: 'pending', sha: HEAD, repository }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('push', { repository }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('ping', null, OWN)).toBeNull();
  });

  it('looks again when a suite waits for approval, since no check run will say so', () => {
    expect(gateTriggerFromWebhook('check_suite', { action: 'completed', repository, check_suite: { conclusion: 'action_required', head_sha: HEAD, pull_requests: [] } }, OWN)).toEqual({
      providerRepositoryId: '42', pullNumbers: [], headSha: HEAD, closed: false, link: null, rerun: false,
    });
  });

  it('ignores every check suite completion, which echoed its own writes, and treats "Re-run all checks" as a re-run', () => {
    // Our own suite completing echoed every check run we wrote; CI suites are covered by their check runs.
    for (const app of [{ id: OWN_APP }, { id: 15368 }]) {
      expect(gateTriggerFromWebhook('check_suite', { action: 'completed', repository, check_suite: { app, head_sha: HEAD, pull_requests: [{ number: 3 }] } }, OWN)).toBeNull();
    }
    expect(gateTriggerFromWebhook('check_suite', { action: 'requested', repository, check_suite: {} }, OWN)).toBeNull();
    expect(gateTriggerFromWebhook('check_suite', { action: 'rerequested', repository, check_suite: { head_sha: HEAD, pull_requests: [{ number: 3 }] } }, OWN)).toEqual({
      providerRepositoryId: '42',
      pullNumbers: [3],
      headSha: HEAD,
      closed: false,
      link: null,
      rerun: true,
    });
  });
});

describe('live pull request gate', () => {
  it('reads the pull request, its files, and head checks without its own run', async () => {
    const fake = queued(
      token,
      { status: 200, body: pull },
      token,
      { status: 200, body: [{ filename: 'src/a.ts', previous_filename: 'src/old.ts', status: 'renamed', additions: 3, deletions: 1 }] },
      token,
      { status: 200, body: { total_count: 0, check_suites: [] } },
      token,
      { status: 200, body: { check_runs: [checkRun(1, 'test'), checkRun(2, OWN, 'completed', 'failure', OWN_APP, gateCheckExternalId('42', 4)), checkRun(3, 'lint', 'in_progress', null)] } },
      token,
      { status: 200, body: { check_runs: [checkRun(2, OWN, 'completed', 'failure', OWN_APP, gateCheckExternalId('42', 4))] } },
      token,
      { status: 200, body: { state: 'failure', sha: HEAD, total_count: 1, statuses: [{ id: 5, node_id: 'S_5', state: 'error', context: 'ci/legacy', description: null, target_url: null }] } },
    );
    const gate = createGitHubPullRequestGate(fake.client, OWN_APP);
    const facts = await gate.readPullRequest(repo, 3, OWN);
    expect(facts).toMatchObject({
      number: 3,
      body: '',
      state: 'open',
      headRef: 'quest/tsk_abcdef12',
      headSha: HEAD,
      author: { providerUserId: '7', login: 'octo' },
      files: [{ path: 'src/a.ts', previousPath: 'src/old.ts', additions: 3, deletions: 1 }],
      filesTruncated: false,
      // Run 2 is ours but written for another pull request on this commit: left out of CI, never adopted.
      ownCheckRunId: null,
      ownCheckRun: null,
      mergedAt: null,
    });
    expect(facts.checks).toEqual([
      { name: 'test', status: 'completed', conclusion: 'success' },
      { name: 'lint', status: 'in_progress', conclusion: null },
      { name: 'ci/legacy', status: 'completed', conclusion: 'failure' },
    ]);
    const paths = fake.requests.filter((request) => !request.url.includes('access_tokens')).map((request) => new URL(request.url).pathname);
    expect(paths).toEqual([
      '/repos/octo/project/pulls/3',
      '/repos/octo/project/pulls/3/files',
      // Suites before runs: a run that appears between the two reads is then in the run list.
      `/repos/octo/project/commits/${HEAD}/check-suites`,
      `/repos/octo/project/commits/${HEAD}/check-runs`,
      `/repos/octo/project/commits/${HEAD}/check-runs`,
      `/repos/octo/project/commits/${HEAD}/status`,
    ]);
    // The second listing asks GitHub for every run of this App's check, not only the newest per name.
    const own = new URL(fake.requests.filter((request) => request.url.includes('check-runs'))[1]!.url).searchParams;
    expect(Object.fromEntries(own)).toEqual({ per_page: '100', check_name: OWN, app_id: String(OWN_APP), filter: 'all' });
  });

  it('reads a workflow held for approval, which has no check run yet, as waiting for an action', async () => {
    const suite = (id: number, appId: number, name: string, conclusion: string | null, runs: number) => ({
      id, status: conclusion ? 'completed' : 'queued', conclusion, latest_check_runs_count: runs, app: { id: appId, name },
    });
    const fake = queued(
      token, { status: 200, body: pull },
      token, { status: 200, body: [] },
      token,
      {
        status: 200,
        body: {
          total_count: 5,
          check_suites: [
            suite(1, 15368, 'GitHub Actions', 'action_required', 0),
            suite(2, 15368, 'GitHub Actions', 'success', 2),
            // Held, but its runs are already listed above.
            suite(3, 60, 'DCO', 'action_required', 1),
            // An app that opens a suite and never reports is not CI.
            suite(4, 55, 'Quiet App', null, 0),
            suite(5, OWN_APP, OWN, 'action_required', 0),
          ],
        },
      },
      token, { status: 200, body: { check_runs: [] } },
      token, { status: 200, body: { check_runs: [] } },
      token, { status: 200, body: { state: 'pending', sha: HEAD, total_count: 0, statuses: [] } },
    );
    const gate = createGitHubPullRequestGate(fake.client, OWN_APP);
    expect((await gate.readPullRequest(repo, 3, OWN)).checks).toEqual([{ name: 'GitHub Actions', status: 'completed', conclusion: 'action_required' }]);
  });

  it('adopts only the latest run GitHub reports as this App\'s own', async () => {
    const read = (runs: unknown[], ownAppId: number) => {
      const fake = queued(
        token,
        { status: 200, body: pull },
        token,
        { status: 200, body: [] },
        token,
        { status: 200, body: { total_count: 0, check_suites: [] } },
        token,
        { status: 200, body: { check_runs: runs } },
        token,
        { status: 200, body: { check_runs: runs } },
        token,
        { status: 200, body: { state: 'success', sha: HEAD, total_count: 0, statuses: [] } },
      );
      return createGitHubPullRequestGate(fake.client, ownAppId).readPullRequest(repo, 3, OWN);
    };
    const mine = gateCheckExternalId('42', 3);
    expect(mine).toBe('github:42#3');
    const runs = [
      checkRun(10, OWN, 'completed', 'failure', OWN_APP, mine),
      checkRun(12, OWN, 'completed', 'failure', OWN_APP, mine),
      // Another pull request on the same head commit, another App, and CI.
      checkRun(13, OWN, 'completed', 'success', OWN_APP, gateCheckExternalId('42', 4)),
      checkRun(14, OWN, 'completed', 'success', 999, mine),
      checkRun(16, 'test', 'completed', 'success', OWN_APP, mine),
    ];
    expect((await read(runs, OWN_APP)).ownCheckRunId).toBe('12');
    expect((await read([checkRun(13, OWN, 'completed', 'success', OWN_APP, gateCheckExternalId('42', 4)), checkRun(14, OWN, 'completed', 'success', 999, mine)], OWN_APP)).ownCheckRunId).toBeNull();
  });

  it('counts a failing check of another App and any commit status that share the Gauntlet name as CI', async () => {
    const fake = queued(
      token,
      { status: 200, body: pull },
      token,
      { status: 200, body: [] },
      token,
      { status: 200, body: { total_count: 0, check_suites: [] } },
      token,
      { status: 200, body: { check_runs: [checkRun(20, OWN, 'completed', 'success', OWN_APP, gateCheckExternalId('42', 3)), checkRun(21, OWN, 'completed', 'failure', 999)] } },
      token,
      { status: 200, body: { check_runs: [checkRun(20, OWN, 'completed', 'success', OWN_APP, gateCheckExternalId('42', 3))] } },
      token,
      { status: 200, body: { state: 'failure', sha: HEAD, total_count: 1, statuses: [{ id: 6, node_id: 'S_6', state: 'failure', context: OWN, description: null, target_url: null }] } },
    );
    const facts = await createGitHubPullRequestGate(fake.client, OWN_APP).readPullRequest(repo, 3, OWN);
    expect(facts.ownCheckRunId).toBe('20');
    expect(facts.checks).toEqual([
      { name: OWN, status: 'completed', conclusion: 'failure' },
      { name: OWN, status: 'completed', conclusion: 'failure' },
    ]);
  });

  it('needs the numeric App id that tells its own runs from another App\'s', () => {
    for (const appId of [0, -1, 1.5, Number.NaN]) expect(() => createGitHubPullRequestGate(queued().client, appId)).toThrow('numeric GitHub App id');
  });

  it('creates a check run once, then updates the same run for that commit', async () => {
    const fake = queued(token, { status: 201, body: checkRun(77, OWN, 'in_progress', null) }, token, { status: 200, body: checkRun(77, OWN) });
    const gate = createGitHubPullRequestGate(fake.client, OWN_APP);
    const base = { name: OWN, headSha: HEAD, title: 'Waiting for CI', summary: 's', text: 't', detailsUrl: 'https://tanduna.test/q', externalId: 'gpr_1' };
    expect(await gate.publishCheck(repo, { ...base, existingCheckRunId: null, status: 'in_progress', conclusion: null })).toEqual({ checkRunId: '77' });
    const readAt = Date.parse('2026-12-09T08:00:00.000Z');
    expect(await gate.publishCheck(repo, { ...base, existingCheckRunId: '77', status: 'completed', conclusion: 'failure', factsReadAt: readAt })).toEqual({ checkRunId: '77' });
    const writes = fake.requests.filter((request) => !request.url.includes('access_tokens'));
    expect(writes.map((request) => [request.method, new URL(request.url).pathname])).toEqual([
      ['POST', '/repos/octo/project/check-runs'],
      ['PATCH', '/repos/octo/project/check-runs/77'],
    ]);
    expect(JSON.parse(writes[0]!.body!)).toEqual({
      name: OWN,
      status: 'in_progress',
      head_sha: HEAD,
      details_url: 'https://tanduna.test/q',
      external_id: 'gpr_1',
      output: { title: 'Waiting for CI', summary: 's', text: 't' },
    });
    expect(JSON.parse(writes[1]!.body!)).toMatchObject({ status: 'completed', conclusion: 'failure' });
    // A completed write states when its verdict's facts were read, never the later time it was sent.
    expect(JSON.parse(writes[1]!.body!).completed_at).toBe('2026-12-09T08:00:00.000Z');
    expect(JSON.parse(writes[0]!.body!)).not.toHaveProperty('completed_at');
    expect(JSON.parse(writes[1]!.body!)).not.toHaveProperty('head_sha');
  });

  it('refuses inconsistent check run writes before calling GitHub', async () => {
    const fake = queued();
    const api = fake.client;
    const write = { installationId: 99, owner: 'octo', repository: 'project', name: OWN, detailsUrl: null, externalId: null, output: { title: 't', summary: 's' } };
    await expect(api.createCheckRun({ ...write, headSha: HEAD, status: 'completed', conclusion: null })).rejects.toThrow(/needs a conclusion/);
    await expect(api.createCheckRun({ ...write, headSha: HEAD, status: 'in_progress', conclusion: 'success' })).rejects.toThrow(/Only a completed/);
    await expect(api.createCheckRun({ ...write, headSha: 'main', status: 'in_progress', conclusion: null })).rejects.toThrow(/full commit id/);
    expect(fake.requests).toHaveLength(0);
  });

  it('finds this pull request\'s own run when another pull request\'s newer run on the same commit hides it from the default listing', async () => {
    const mine = { ...checkRun(30, OWN, 'completed', 'success', OWN_APP, gateCheckExternalId('42', 3)), completed_at: '2026-12-09T08:00:00Z', details_url: 'https://tanduna.test/projects/p/tasks/tsk_abcdef12' };
    const theirs = checkRun(31, OWN, 'completed', 'failure', OWN_APP, gateCheckExternalId('42', 4));
    const fake = queued(
      token,
      { status: 200, body: { ...pull, state: 'closed', merged: true, merged_at: '2026-12-09T08:00:05Z' } },
      token,
      { status: 200, body: [] },
      token,
      { status: 200, body: { total_count: 0, check_suites: [] } },
      token,
      // GitHub's default listing keeps only the newest run per name: the other pull request's.
      { status: 200, body: { check_runs: [theirs] } },
      token,
      { status: 200, body: { check_runs: [mine, theirs] } },
      token,
      { status: 200, body: { state: 'success', sha: HEAD, total_count: 0, statuses: [] } },
    );
    const facts = await createGitHubPullRequestGate(fake.client, OWN_APP).readPullRequest(repo, 3, OWN);
    expect(facts.state).toBe('merged');
    expect(facts.mergedAt).toBe(Date.parse('2026-12-09T08:00:05Z'));
    expect(facts.ownCheckRun).toEqual({ id: '30', status: 'completed', conclusion: 'success', completedAt: Date.parse('2026-12-09T08:00:00Z'), detailsUrl: 'https://tanduna.test/projects/p/tasks/tsk_abcdef12' });
  });

  it('flags a file list that reached the provider cap', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({ filename: `f${i}`, status: 'added', additions: 1, deletions: 0 }));
    const responses: GitHubHttpResponse[] = [token];
    for (let i = 0; i < 30; i++) responses.push({ status: 200, headers: i < 29 ? { link: `<https://api.example.test/next${i}>; rel="next"` } : {}, body: page });
    const fake = queued(...responses);
    const result = await fake.client.listPullRequestFiles(99, 'octo', 'project', 3);
    expect(result.files).toHaveLength(3000);
    expect(result.truncated).toBe(true);
  });
});

describe('mock pull request gate', () => {
  it('serves stored pull requests, records writes, and fails once on demand', async () => {
    const gate = createMockPullRequestGate();
    gate.putPullRequest({
      providerRepositoryId: '42',
      number: 3,
      title: 't',
      body: '',
      htmlUrl: 'https://github.com/octo/project/pull/3',
      state: 'open',
      draft: false,
      headRef: 'quest/x',
      headSha: HEAD,
      author: null,
      files: [],
      filesTruncated: false,
      checks: [{ name: OWN, status: 'completed', conclusion: 'success' }, { name: 'test', status: 'completed', conclusion: 'success' }],
    });
    expect((await gate.readPullRequest(repo, 3, OWN)).checks.map((check) => check.name)).toEqual(['test']);
    await expect(gate.readPullRequest(repo, 4, OWN)).rejects.toThrow(/not found/);
    gate.failNext.publish = new Error('GitHub is down');
    const publication = { name: OWN, headSha: HEAD, existingCheckRunId: null, status: 'completed' as const, conclusion: 'success' as const, title: 't', summary: 's', text: '', detailsUrl: null, externalId: gateCheckExternalId('42', 3) };
    await expect(gate.publishCheck(repo, publication)).rejects.toThrow('GitHub is down');
    expect(await gate.publishCheck(repo, publication)).toEqual({ checkRunId: '1' });
    expect(await gate.publishCheck(repo, { ...publication, existingCheckRunId: '1' })).toEqual({ checkRunId: '1' });
    expect(gate.published).toHaveLength(2);
    // Like GitHub, the mock reports the latest run it wrote on the head commit.
    expect((await gate.readPullRequest(repo, 3, OWN)).ownCheckRunId).toBe('1');
  });
});
