import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { GAUNTLET_CHECK_NAME, type TaskRevisionFields } from '@multiplayer/domain';
import { createGitHubAdapter, createMockPullRequestGate, type MockPullRequestGate, type PullRequestFacts } from '@multiplayer/github';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const SECRET = 'whsec';
const SLUG = 'gauntlet-quests';
/** GitHub sends numeric repository ids; the fixture connection is pointed at this one. */
const REPO = '4242';
const HEAD_A = 'a'.repeat(40);
const HEAD_B = 'b'.repeat(40);

const fields: TaskRevisionFields = {
  title: 'Gauntlet quest',
  goal: 'Ship the parser fix',
  body: 'Saved fixture instructions',
  acceptanceCriteria: ['Parser accepts the sample'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/**'],
  prohibitedPaths: ['src/secrets/**'],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};

const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
let deliveries = 0;

describe('Gauntlet v0 across storage backends', () => {
  let app: TestApp;
  let gate: MockPullRequestGate;
  let projectId: string;
  let taskId: string;

  async function deliver(event: string, payload: Record<string, unknown>, deliveryId = `del_${++deliveries}`) {
    const body = JSON.stringify({ ...payload, repository: { id: Number(REPO) } });
    return app.applyGitHubWebhook(sign(body), event, body, deliveryId);
  }

  function pull(overrides: Partial<PullRequestFacts> = {}): PullRequestFacts {
    return {
      providerRepositoryId: REPO,
      number: 7,
      title: 'Fix the parser',
      body: 'Small fix.',
      htmlUrl: 'https://github.com/fixture/project/pull/7',
      state: 'open',
      draft: false,
      headRef: `quest/${taskId}`,
      headSha: HEAD_A,
      author: { providerUserId: '700', login: 'member-gh' },
      files: [{ path: 'src/parser.ts', previousPath: null, additions: 20, deletions: 4 }],
      filesTruncated: false,
      checks: [{ name: 'test', status: 'completed', conclusion: 'success' }],
      ...overrides,
    };
  }

  function pullEvent(facts: PullRequestFacts, action = 'opened') {
    return { action, number: facts.number, pull_request: { number: facts.number, body: facts.body, head: { ref: facts.headRef, sha: facts.headSha } } };
  }

  async function linkIdentity(userId: string, providerUserId: string) {
    const record = { id: `sci_${userId}`, userId, provider: 'github' as const, providerUserId, providerNodeId: `U_${providerUserId}`, login: `${userId}-gh`, createdAt: 1, refreshedAt: 1 };
    if (app instanceof MultiplayerApp) app.db.sourceControlIdentities.push(record);
    else
      await ownerTestPool()!.query(
        'INSERT INTO source_control_identities (id, user_id, provider, provider_user_id, provider_node_id, login, created_at, refreshed_at) VALUES ($1,$2,$3,$4,$5,$6,1,1)',
        [record.id, userId, 'github', providerUserId, record.providerNodeId, record.login],
      );
  }

  async function markPublished(id: string) {
    if (app instanceof MultiplayerApp) app.db.taskPublicationEntries.find((entry) => entry.taskId === id)!.state = 'LEGACY_UNREVIEWED';
    else await ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [id]);
  }

  beforeEach(async () => {
    gate = createMockPullRequestGate();
    app = await createTestApp({ adapters: { ...defaultAdapters(), github: createGitHubAdapter({ webhookSecret: SECRET }), pullRequestGate: gate } });
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Mia Member', password: 'password123' });
    await app.createSeedUser({ id: 'other', email: 'other@local.test', username: 'other', displayName: 'Other', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Gauntlet quests', slug: SLUG, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    projectId = project.id;
    await app.joinCommunity('member', projectId);
    await app.joinCommunity('other', projectId);
    const task = await app.createTask('owner', projectId, fields);
    await preparePublicationReadFixture(app, { id: projectId }, [task]);
    taskId = task.id;
    await markPublished(taskId);
    await app.claimTask('member', taskId, 'On it');
    await linkIdentity('member', '700');
    if (app instanceof MultiplayerApp) {
      for (const row of app.db.repositories) row.providerRepositoryId = REPO;
    } else {
      await ownerTestPool()!.query('UPDATE repositories SET provider_repository_id = $1', [REPO]);
    }
  });

  it('passes a linked, claimed, fenced pull request and publishes one success check run', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
    expect(gate.published[0]).toMatchObject({ name: GAUNTLET_CHECK_NAME, headSha: HEAD_A, status: 'completed', conclusion: 'success', existingCheckRunId: null });
    expect(gate.published[0]!.detailsUrl).toMatch(new RegExp(`/projects/${SLUG}/tasks/${taskId}$`));
    expect(gate.published[0]!.summary).toContain('**Claim: pass.**');

    const view = await app.getQuestGauntlet(SLUG, taskId, null);
    expect(view).toMatchObject({ settings: { sizeClass: 'M', maxChangedLines: null }, isDefault: true, budget: 600, canManage: false });
    expect(view.pulls).toHaveLength(1);
    expect(view.pulls[0]).toMatchObject({ number: 7, status: 'PASSED', publishState: 'PUBLISHED', changedLines: 24, authorLogin: 'member-gh' });
    expect(Object.keys(view.pulls[0]!)).not.toContain('publishError');
  });

  it('ignores pull requests that name no quest and replays of a delivery', async () => {
    const unlinked = pull({ headRef: 'feature/other', body: 'No quest here' });
    gate.putPullRequest(unlinked);
    expect((await deliver('pull_request', { ...pullEvent(unlinked)})).gauntlet).toEqual([]);
    expect(gate.published).toHaveLength(0);

    const facts = pull();
    gate.putPullRequest(facts);
    const first = await deliver('pull_request', { ...pullEvent(facts)}, 'del_same');
    const replay = await deliver('pull_request', { ...pullEvent(facts)}, 'del_same');
    expect(first.gauntlet).toHaveLength(1);
    expect(replay).toMatchObject({ duplicate: true, gauntlet: [] });
    // A new delivery with the same facts re-evaluates but does not write to GitHub again.
    const again = await deliver('pull_request', { ...pullEvent(facts, 'edited')});
    expect(again.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
  });

  it('bounces fence and claim violations, then passes on a fixed push with a new check run', async () => {
    await linkIdentity('other', '900');
    const bad = pull({ author: { providerUserId: '900', login: 'other-gh' }, files: [{ path: 'package.json', previousPath: null, additions: 1, deletions: 0 }] });
    gate.putPullRequest(bad);
    const bounced = await deliver('pull_request', { ...pullEvent(bad)});
    expect(bounced.gauntlet[0]).toMatchObject({ status: 'BOUNCED', publishState: 'PUBLISHED' });
    expect(gate.published[0]).toMatchObject({ conclusion: 'failure', title: expect.stringMatching(/^Bounced/) });
    expect(gate.published[0]!.summary).toContain('claimed by Mia Member');
    expect(gate.published[0]!.summary).toContain('`package.json`');

    const fixed = pull({ headSha: HEAD_B });
    gate.putPullRequest(fixed);
    const passed = await deliver('pull_request', { ...pullEvent(fixed, 'synchronize')});
    expect(passed.gauntlet[0]).toMatchObject({ status: 'PASSED', publishState: 'PUBLISHED' });
    expect(gate.published[1]).toMatchObject({ headSha: HEAD_B, existingCheckRunId: null, conclusion: 'success' });
    expect(gate.published[1]!.checkRunId).not.toBe(gate.published[0]!.checkRunId);
  });

  it('bounces a holder without a linked GitHub account', async () => {
    await app.releaseTaskClaim('member', taskId);
    await app.claimTask('other', taskId);
    const facts = pull({ author: { providerUserId: '900', login: 'other-gh' } });
    gate.putPullRequest(facts);
    await deliver('pull_request', { ...pullEvent(facts)});
    expect(gate.published[0]!.summary).toContain('has not linked a GitHub account');
  });

  it('waits for CI, then updates the same check run when the suite completes', async () => {
    const running = pull({ checks: [{ name: 'test', status: 'in_progress', conclusion: null }] });
    gate.putPullRequest(running);
    const pending = await deliver('pull_request', { ...pullEvent(running)});
    expect(pending.gauntlet[0]).toMatchObject({ status: 'PENDING', publishState: 'PUBLISHED' });
    expect(gate.published[0]).toMatchObject({ status: 'in_progress', conclusion: null });

    gate.putPullRequest(pull());
    // Our own check run completing is ignored; the project's CI completing is not.
    expect((await deliver('check_run', { action: 'completed', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] }})).gauntlet).toEqual([]);
    const done = await deliver('check_suite', { action: 'completed', check_suite: { head_sha: HEAD_A, pull_requests: [] }});
    expect(done.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published[1]).toMatchObject({ existingCheckRunId: gate.published[0]!.checkRunId, status: 'completed', conclusion: 'success' });
  });

  it('keeps a verdict pending when GitHub refuses the check run and reconciles it later', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    gate.failNext.publish = new Error('Resource not accessible by integration');
    const failed = await deliver('pull_request', { ...pullEvent(facts)});
    expect(failed.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'FAILED' }]);
    expect((await app.getQuestGauntlet(SLUG, taskId, null)).pulls[0]).toMatchObject({ status: 'PASSED', publishState: 'FAILED' });

    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
    expect(await app.reconcileGauntlet()).toEqual([]);
  });

  it('records a failed provider read and evaluates it on reconcile', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    gate.failNext.read = new Error('GitHub timed out');
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet).toEqual([{ pullNumber: 7, status: null, publishState: 'NONE' }]);
    expect(gate.published).toHaveLength(0);
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
  });

  it('never confirms a quest from another repository', async () => {
    const other = await app.createSeedProject('owner', { name: 'Elsewhere', slug: 'elsewhere', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PRIVATE', kind: 'OPEN_SOURCE' });
    const foreign = await app.createTask('owner', other.id, fields);
    const facts = pull({ headRef: `quest/${foreign.id}` });
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet[0]).toMatchObject({ status: 'BOUNCED' });
    expect(gate.published[0]!.summary).toContain('does not exist or is not public');
    expect(gate.published[0]!.detailsUrl).toBeNull();
    expect((await app.getQuestGauntlet(SLUG, taskId, 'owner')).pulls).toEqual([]);
  });

  it('lets maintainers set the size rule, and only maintainers', async () => {
    await expect(app.setQuestGauntletSettings('member', SLUG, taskId, { sizeClass: 'L', maxChangedLines: null })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'XL', maxChangedLines: null } as never)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const small = await app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'S', maxChangedLines: null });
    expect(small).toMatchObject({ budget: 300, isDefault: false, canManage: true });
    const custom = await app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'S', maxChangedLines: 20 });
    expect(custom.budget).toBe(20);
    expect((await app.getQuestGauntlet(SLUG, taskId, null)).budget).toBe(20);
    expect((await app.getQuestGauntlet(SLUG, taskId, 'owner')).canManage).toBe(true);

    const facts = pull();
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet[0]).toMatchObject({ status: 'BOUNCED' });
    expect(gate.published[0]!.summary).toMatch(/24 changed lines; the budget is 20/);

    expect(await app.setQuestGauntletSettings('owner', SLUG, taskId, null)).toMatchObject({ isDefault: true, budget: 600 });
  });

  it('hides a draft quest and its Gauntlet from readers who cannot see it', async () => {
    const draft = await app.createTask('owner', projectId, fields);
    await expect(app.getQuestGauntlet(SLUG, draft.id, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.getQuestGauntlet(SLUG, draft.id, 'member')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await app.getQuestGauntlet(SLUG, draft.id, 'owner')).canManage).toBe(true);
  });

});
