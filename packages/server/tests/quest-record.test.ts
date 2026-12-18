import { createHistoryApp, type PlanHistoryFixture } from './helpers/history/app.js';
import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { GAUNTLET_CHECK_NAME, type TaskRevisionFields } from '@multiplayer/domain';
import { createGitHubAdapter, createMockPullRequestGate, type MockPullRequestGate, type PullRequestFactsInput } from '@multiplayer/github';
import { defaultAdapters } from '../src/app.js';
import { evaluateGauntletPull, questIdFromDetailsUrl } from '../src/gauntlet.js';
import type { PgContext } from '../src/pg/client.js';
import { pgGauntletStore } from '../src/pg/gauntlet.js';
import type { TaskPublicationReviewAdapter } from './helpers/history/review.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { ownerTestPool } from './helpers/test-app.js';

const SECRET = 'whsec';
const SLUG = 'record-quests';
const REPO = '4343';
const HEAD = 'a'.repeat(40);
const T0 = 1_800_000_000_000;

const fields: TaskRevisionFields = {
  title: 'Record quest',
  goal: 'Ship the parser fix',
  body: 'Saved fixture instructions',
  acceptanceCriteria: ['Parser accepts the sample'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/**'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};

/** A passing plan review with no provider call, as the publication tests use. */
const reviewer: TaskPublicationReviewAdapter = {
  mode: 'responses',
  async review(request) {
    return { requestId: request.requestId, snapshotHash: request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1,
      summary: 'Synthetic fixture', limitations: ['No provider called'], findings: [],
      evidence: { kind: 'provider', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture',
        providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
  },
};

const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
let deliveries = 0;

describe('Record v1: a merged quest pull request on the public profile', () => {
  let app: PlanHistoryFixture;
  let gate: MockPullRequestGate;
  let projectId: string;
  let taskId: string;
  let taskIdB: string;
  let clock: number;

  /** Every call is a distinct delivery: GitHub sent another event, it did not resend one. */
  async function deliver(payload: Record<string, unknown>, eventName = 'pull_request') {
    const body = JSON.stringify({ ...payload, repository: { id: Number(REPO) } });
    return app.applyGitHubWebhook(sign(body), eventName, body, `rec_${++deliveries}`);
  }

  function pull(overrides: Partial<PullRequestFactsInput> = {}): PullRequestFactsInput {
    return {
      providerRepositoryId: REPO,
      number: 7,
      title: 'Fix the parser',
      body: 'Small fix.',
      htmlUrl: 'https://github.com/fixture/project/pull/7',
      state: 'open',
      draft: false,
      headRef: `quest/${taskId}`,
      headSha: HEAD,
      author: { providerUserId: '700', login: 'member-gh' },
      files: [{ path: 'src/parser.ts', previousPath: null, additions: 20, deletions: 4 }],
      filesTruncated: false,
      checks: [{ name: 'test', status: 'completed', conclusion: 'success' }],
      ...overrides,
    };
  }

  const event = (facts: PullRequestFactsInput, action: string, merged = false) => ({
    action,
    number: facts.number,
    pull_request: { number: facts.number, body: facts.body, merged, head: { ref: facts.headRef, sha: facts.headSha } },
  });

  /** Opens the pull request (its passing check completes when its facts were read), then merges `after` ms later. */
  async function passThenMerge(after: number, facts = pull()) {
    gate.putPullRequest(facts);
    const opened = await deliver(event(facts, 'opened'));
    expect(opened.gauntlet).toEqual([{ pullNumber: facts.number, status: 'PASSED', publishState: 'PUBLISHED' }]);
    const completedAt = gate.published.at(-1)!.writtenAt;
    return { result: await close(facts, completedAt + after), mergedAt: completedAt + after };
  }

  async function close(facts: PullRequestFactsInput, mergedAt: number | null) {
    gate.putPullRequest({ ...facts, state: mergedAt === null ? 'closed' : 'merged', mergedAt });
    return deliver(event(facts, 'closed', mergedAt !== null));
  }

  async function records() {
    return app.getPublicQuestRecords('member');
  }

  async function owner(sql: string, params: unknown[]) {
    await ownerTestPool()!.query(sql, params);
  }

  /** The stored verdict with its evidence, apart from the request counters a later event may move. */
  async function stored(number = 7) {
    const result = await ownerTestPool()!.query(
      `SELECT status, checks, changed_lines, budget, evaluated_sha, evaluated_at, passed_at, check_run_id, check_run_sha, publish_state, published_at,
              pull_state, head_sha, task_id, linked_task_ids, request_seq, evaluated_seq, evaluation_error, rerun_seq, rerun_attempt_seq, rerun_attempt_base
         FROM gauntlet_pulls WHERE provider_repository_id = $1 AND pull_number = $2`,
      [REPO, number],
    );
    const { request_seq, evaluated_seq, evaluation_error, rerun_seq, rerun_attempt_seq, rerun_attempt_base, ...evidence } = result.rows[0] as Record<string, unknown>;
    return {
      evidence,
      requestSeq: Number(request_seq),
      evaluatedSeq: Number(evaluated_seq),
      evaluationError: evaluation_error,
      rerun: [rerun_seq, rerun_attempt_seq, rerun_attempt_base],
    };
  }

  /** What the quest page shows for the pull request. Read as the maintainer, who still sees a project gone private. */
  async function shown(number = 7, quest = taskId) {
    return (await app.getQuestGauntlet(SLUG, quest, 'owner')).pulls.find((item) => item.number === number);
  }

  /** The verdict, as stored and as shown, with how many check runs GitHub has received. */
  async function snapshot() {
    return { row: await stored(), view: await shown(), writes: gate.published.length };
  }

  /** The stored pass, its evidence and the page are what they were, and the latest request is answered. */
  async function expectPassKept(before: Awaited<ReturnType<typeof snapshot>>) {
    const after = await stored();
    expect(after.evidence).toEqual(before.row.evidence);
    expect(after.evaluatedSeq).toBe(after.requestSeq);
    expect(await shown()).toEqual({ ...before.view, updatedAt: expect.any(Number) });
    await expectOneCredit(before.writes);
  }

  /** One Record and one merge notice, nothing written to GitHub since `writes`, nothing offered for review. */
  async function expectOneCredit(writes: number) {
    expect(await storedRecords()).toEqual([{ taskId }]);
    expect(await mergeNotices('member')).toHaveLength(1);
    expect(gate.published).toHaveLength(writes);
    expect(await app.listReviewQueue('owner')).toEqual([]);
    expect(await shown(7, taskIdB)).toBeUndefined();
  }

  const fixtureRepository = { installationId: 1, fullName: 'fixture/project', providerRepositoryId: REPO };

  async function mergeNotices(userId: string) {
    const result = await ownerTestPool()!.query<{ title: string; body: string; target_url: string }>(
      "SELECT title, body, target_url FROM notifications WHERE user_id = $1 AND title = 'Your quest was merged'",
      [userId],
    );
    return result.rows;
  }

  beforeEach(async () => {
    clock = T0;
    gate = createMockPullRequestGate();
    gate.clock = () => clock;
    app = await createHistoryApp({ adapters: { ...defaultAdapters(), github: createGitHubAdapter({ webhookSecret: SECRET }), pullRequestGate: gate } });
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Mia Member', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Record quests', slug: SLUG, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    projectId = project.id;
    await app.joinCommunity('member', projectId);
    const task = await app.createTask('owner', projectId, fields);
    const taskB = await app.createTask('owner', projectId, { ...fields, title: 'Second quest' });
    await preparePublicationReadFixture(app, { id: projectId }, [task, taskB]);
    taskId = task.id;
    taskIdB = taskB.id;
    // Published through review, like a real quest: submit, review, vote, approve.
    const proposal = await app.createProposal('owner', projectId, 'Record plan', 'Synthetic planned work');
    const plan = await app.submitTaskPublication('owner', projectId, { proposalId: proposal.id, optionKey: 'yes', taskIds: [taskId, taskIdB], waves: [{ id: 'w1', name: 'Wave 1', taskIds: [taskId, taskIdB] }] });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    
    await app.reviewTaskPublication('owner', plan.id);
    await app.openVote('owner', proposal.id);
    await app.decideProposal('owner', proposal.id, true, 'yes');
    await app.claimTask('member', taskId, 'On it');
    await app.claimTask('member', taskIdB, 'On it too');
    const identity = { id: 'sci_member', userId: 'member', provider: 'github' as const, providerUserId: '700', providerNodeId: 'U_700', login: 'member-gh', createdAt: 1, refreshedAt: 1 };
    await owner(
        'INSERT INTO source_control_identities (id, user_id, provider, provider_user_id, provider_node_id, login, created_at, refreshed_at) VALUES ($1,$2,$3,$4,$5,$6,1,1)',
        [identity.id, 'member', 'github', '700', identity.providerNodeId, identity.login],
      );
      await owner('UPDATE repositories SET provider_repository_id = $1', [REPO]);
  });

  it('records a merge whose passing check completed before it, for the linked author, shown to every viewer', async () => {
    const { result, mergedAt } = await passThenMerge(1000);
    expect(result.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
    expect(await records()).toEqual([
      expect.objectContaining({ taskId, questTitle: 'Record quest', projectSlug: SLUG, projectName: 'Record quests', pullNumber: 7, htmlUrl: 'https://github.com/fixture/project/pull/7', mergedAt }),
    ]);
    expect(await app.getPublicQuestRecords('owner')).toEqual([]);
    expect(await app.getPublicQuestRecords('nobody')).toEqual([]);
  });

  it('marks the quest DONE with its Record, keeps the claim as history, and stays idempotent on replay (TD-306)', async () => {
    const { mergedAt } = await passThenMerge(1000);
    const done = (await app.getScopedTask(SLUG, taskId, 'owner')).task;
    expect(done.status).toBe('DONE');
    expect(done.claim).toMatchObject({ userId: 'member' });
    const before = await snapshot();
    expect(before.view).toMatchObject({ pullState: 'merged', headSha: HEAD, status: 'PASSED', publishState: 'PUBLISHED' });
    // A replayed close finds the Record and the quest unchanged.
    const replay = await close(pull(), mergedAt);
    expect((await app.getScopedTask(SLUG, taskId, 'owner')).task.status).toBe('DONE');
    expect(await records()).toHaveLength(1);
    // The pass that earned the Record is still the stored verdict and what the quest page shows (TL-A12).
    expect(replay.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect((await stored()).requestSeq).toBe(before.row.requestSeq + 1);
    await expectPassKept(before);
    // The other quest of the plan is untouched; a merged quest leaves the open board.
    expect((await app.getScopedTask(SLUG, taskIdB, 'owner')).task.status).toBe('CLAIMED');
    expect((await app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0 })).quests.map((quest) => quest.task.id)).not.toContain(taskId);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['a late push event that names an older head', () => deliver({ ...event(pull(), 'synchronize'), pull_request: { number: 7, body: 'Small fix.', head: { ref: `quest/${taskId}`, sha: 'c'.repeat(40) } } })],
    ['a commit status on the merged commit', () => deliver({ sha: HEAD, state: 'success' }, 'status')],
    ['a re-run request on its check', () => deliver({ action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD, pull_requests: [{ number: 7 }] } }, 'check_run')],
  ])('keeps the recorded pass when GitHub sends %s', async (_name, send) => {
    await passThenMerge(1000);
    const before = await snapshot();
    await send();
    expect((await stored()).requestSeq).toBe(before.row.requestSeq + 1);
    await expectPassKept(before);
  });

  it('keeps the recorded pass on its quest when the description is edited to name another quest', async () => {
    const first = pull({ headRef: 'feature/parser', body: `Quest: ${taskId}` });
    const { mergedAt } = await passThenMerge(1000, first);
    const before = await snapshot();
    const edited = { ...first, body: `Quest: ${taskIdB}`, state: 'merged' as const, mergedAt };
    gate.putPullRequest(edited);
    await deliver(event(edited, 'edited', true));
    await expectPassKept(before);
    expect((await app.getScopedTask(SLUG, taskIdB, 'owner')).task.status).toBe('CLAIMED');
  });

  it('keeps the recorded pass through a failed read, and clears the error once GitHub answers', async () => {
    const { mergedAt } = await passThenMerge(1000);
    const before = await snapshot();
    gate.failNext.read = new Error('GitHub is down');
    await close(pull(), mergedAt);
    const failed = await stored();
    expect(failed).toMatchObject({ evidence: before.row.evidence, evaluationError: 'GitHub is down' });
    expect(failed.evaluatedSeq).toBeLessThan(failed.requestSeq);
    await app.reconcileGauntlet();
    expect((await stored()).evaluationError).toBeNull();
    await expectPassKept(before);
  });

  it('acknowledges only the request its read covered, and writes nothing once another worker holds the pull request', async () => {
    await passThenMerge(1000);
    await owner("UPDATE gauntlet_pulls SET rerun_attempt_seq = 1, rerun_attempt_base = '1' WHERE pull_number = 7", []);
    const before = await snapshot();
    const rows = pgGauntletStore((app as unknown as { ctx(): PgContext }).ctx());
    const appUrl = gate.published[0]!.detailsUrl!.split('/projects/')[0]!;
    const connections = await rows.connections(REPO);
    const row = (await rows.findPull(REPO, 7))!;
    // A worker takes the row for one request; a second request arrives while it reads GitHub.
    await rows.requestPull(row, Date.now(), false);
    const held = (await rows.acquirePull(REPO, 7, 'gls_first', Date.now(), 60_000))!;
    await rows.requestPull(row, Date.now(), false);
    const lease = { holder: 'gls_first', renew: async () => true };
    expect(await evaluateGauntletPull(rows, gate, connections, held, appUrl, lease)).toEqual({ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' });
    const covered = await stored();
    expect(covered).toMatchObject({ evidence: before.row.evidence, evaluatedSeq: held.requestSeq, requestSeq: held.requestSeq + 1, rerun: before.row.rerun });
    // Another worker took the row over: the first one writes nothing more.
    await owner("UPDATE gauntlet_pulls SET lease_holder = 'gls_second' WHERE pull_number = 7", []);
    expect(await evaluateGauntletPull(rows, gate, connections, { ...held, requestSeq: held.requestSeq + 1 }, appUrl, lease)).toBeNull();
    expect(await stored()).toEqual(covered);
    // The newer request is answered by the next pass, with the same recorded pass.
    await owner('UPDATE gauntlet_pulls SET lease_holder = NULL, lease_until = NULL WHERE pull_number = 7', []);
    await app.reconcileGauntlet();
    expect((await stored()).rerun).toEqual(before.row.rerun);
    await expectPassKept(before);
  });

  /** A later write on the credited check run, as GitHub would show it: same run, changed in one respect. */
  const rewriteCheck = (change: Record<string, unknown>) =>
    gate.publishCheck(fixtureRepository, { ...gate.published[0]!, existingCheckRunId: gate.published[0]!.checkRunId, ...change });
  const merged = (mergedAt: number, overrides: Partial<PullRequestFactsInput> = {}) => ({ ...pull(overrides), state: 'merged' as const, mergedAt });

  it.each<[string, (mergedAt: number) => Promise<PullRequestFactsInput | void> | PullRequestFactsInput]>([
    ['GitHub shows another commit as its head', (at) => merged(at, { headSha: 'b'.repeat(40) })],
    ['GitHub reports another merge time', (at) => merged(at + 1)],
    ['GitHub reports another author', (at) => merged(at, { author: { providerUserId: '900', login: 'other-gh' } })],
    ['the author’s GitHub account is now linked to someone else', () => owner("UPDATE source_control_identities SET user_id = 'owner' WHERE provider_user_id = '700'", [])],
    ['its check now shows a failure', async () => void (await rewriteCheck({ conclusion: 'failure' }))],
    ['its check completed only after the merge', async (at) => void (await rewriteCheck({ factsReadAt: at }))],
    ['its check links another quest', async () => void (await rewriteCheck({ detailsUrl: gate.published[0]!.detailsUrl!.replace(taskId, taskIdB) }))],
    ['a newer run than the stored one is on its commit', async () => void (await rewriteCheck({ existingCheckRunId: null }))],
    ['the answer to its check was never stored', () => owner("UPDATE gauntlet_pulls SET publish_state = 'PENDING', check_run_id = NULL, check_run_sha = NULL, published_at = NULL", [])],
    ['the stored verdict belongs to another quest', () => owner('UPDATE gauntlet_pulls SET task_id = $1', [taskIdB])],
    ['the stored pull is open', () => owner("UPDATE gauntlet_pulls SET pull_state = 'open' WHERE pull_number = 7", [])],
    ['the stored verdict is pending', () => owner("UPDATE gauntlet_pulls SET status = 'PENDING' WHERE pull_number = 7", [])],
    ['the stored evaluation names another commit', () => owner('UPDATE gauntlet_pulls SET evaluated_sha = $1 WHERE pull_number = 7', ['b'.repeat(40)])],
    ['the stored check names another commit', () => owner('UPDATE gauntlet_pulls SET check_run_sha = $1 WHERE pull_number = 7', ['b'.repeat(40)])],
    ['the stored author changed', () => owner("UPDATE gauntlet_pulls SET author_provider_user_id = '900' WHERE pull_number = 7", [])],
    ['only its repository went private', () => owner("UPDATE repositories SET visibility = 'PRIVATE' WHERE project_id = $1", [projectId])],
    ['its project went private', () => owner("UPDATE projects SET visibility = 'PRIVATE' WHERE id = $1", [projectId])],
    ['its quest was superseded', () => owner('UPDATE tasks SET supersession = $2::jsonb WHERE id = $1', [taskId, JSON.stringify({ supersededByTaskId: 'tsk_replacement000', reason: 'Re-planned' })])],
    ['its quest is no longer published through review', () => owner("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED', publication_id = NULL, proposal_id = NULL WHERE task_id = $1", [taskId])],
  ])('judges a recorded merge again, with no second credit, when %s', async (_name, change) => {
    const { mergedAt } = await passThenMerge(1000);
    const facts = (await change(mergedAt)) ?? merged(mergedAt);
    const writes = gate.published.length;
    gate.putPullRequest(facts);
    await deliver(event(facts, 'closed', true));
    const after = await stored();
    expect(after.evidence).toMatchObject({ status: 'BOUNCED', pull_state: 'merged', evaluated_sha: facts.headSha });
    expect(after.evaluatedSeq).toBe(after.requestSeq);
    expect(await app.getPublicQuestRecords('owner')).toEqual([]);
    await expectOneCredit(writes);
  });

  it('gives another pull request that names the finished quest neither its pass nor a Record', async () => {
    await passThenMerge(1000);
    const before = await snapshot();
    // Opened after the quest closed: bounced on GitHub, then merged anyway.
    const late = pull({ number: 8, htmlUrl: 'https://github.com/fixture/project/pull/8', headSha: 'b'.repeat(40) });
    gate.putPullRequest(late);
    expect((await deliver(event(late, 'opened'))).gauntlet).toEqual([{ pullNumber: 8, status: 'BOUNCED', publishState: 'PUBLISHED' }]);
    await close(late, gate.published.at(-1)!.writtenAt + 1000);
    // Merged on the credited commit without a check run of its own.
    const twin = merged(T0 + 5000, { number: 9, htmlUrl: 'https://github.com/fixture/project/pull/9' });
    gate.putPullRequest(twin);
    await deliver(event(twin, 'closed', true));
    for (const number of [8, 9]) expect((await stored(number)).evidence).toMatchObject({ status: 'BOUNCED', pull_state: 'merged' });
    expect(gate.published).toHaveLength(before.writes + 1);
    await expectPassKept({ ...before, writes: before.writes + 1 });
  });

  it('tells the author once that their quest was merged, with a link to it', async () => {
    const { mergedAt } = await passThenMerge(1000);
    await close(pull(), mergedAt);
    expect(await mergeNotices('member')).toEqual([
      { title: 'Your quest was merged', body: 'Pull request #7 for "Record quest" was merged in Record quests.', target_url: `/projects/${SLUG}/tasks/${taskId}` },
    ]);
    expect(await mergeNotices('owner')).toEqual([]);
  });

  it.each([
    ['sends no merge notice to an author who can no longer open the project', false],
    ['still tells an author who left but is a platform admin, who can open any project', true],
  ])('%s', async (_name, platformAdmin) => {
    await owner('UPDATE users SET is_platform_admin = $1 WHERE id = $2', [platformAdmin, 'member']);
    gate.putPullRequest(pull());
    await deliver(event(pull(), 'opened'));
    // The project goes private, and the author leaves it, while the pull request waits.
    await owner("UPDATE projects SET visibility = 'PRIVATE' WHERE id = $1", [projectId]);
    await owner("DELETE FROM project_members WHERE project_id = $1 AND user_id = 'member'", [projectId]);
    await close(pull(), gate.published.at(-1)!.writtenAt + 1000);
    expect(await storedRecords()).toEqual([{ taskId }]);
    expect(await mergeNotices('member')).toHaveLength(platformAdmin ? 1 : 0);
  });

  it('keeps the Record of a quest whose stored supersession is JSON null, and leaves that quest open', async () => {
     // a value only Postgres rows can hold
    await owner(`UPDATE tasks SET supersession = 'null'::jsonb WHERE id = $1`, [taskId]);
    await passThenMerge(1000);
    expect(await records()).toHaveLength(1);
    expect((await app.getScopedTask(SLUG, taskId, 'owner')).task.status).toBe('CLAIMED');
  });

  it('leaves the quest open when the merge earns no Record', async () => {
    await passThenMerge(0);
    expect(await records()).toEqual([]);
    expect((await app.getScopedTask(SLUG, taskId, 'owner')).task.status).toBe('CLAIMED');
    gate.putPullRequest(pull({ number: 8, headSha: 'b'.repeat(40) }));
    await deliver(event(pull({ number: 8, headSha: 'b'.repeat(40) }), 'opened'));
    await close(pull({ number: 8, headSha: 'b'.repeat(40) }), null);
    expect((await app.getScopedTask(SLUG, taskId, 'owner')).task.status).toBe('CLAIMED');
  });

  it('records nothing for a pull request closed without merging', async () => {
    gate.putPullRequest(pull());
    await deliver(event(pull(), 'opened'));
    await close(pull(), null);
    expect(await records()).toEqual([]);
  });

  it('records nothing when the passing check completed in the same second as the merge', async () => {
    await passThenMerge(0);
    expect(await records()).toEqual([]);
  });

  it('records nothing when GitHub shows the run updated to failure before the merge, though the local save was lost', async () => {
    gate.putPullRequest(pull());
    await deliver(event(pull(), 'opened'));
    const passed = gate.published[0]!;
    // A later write reached GitHub on the same run, but its worker never saved it.
    clock = T0 + 500;
    await gate.publishCheck({ installationId: 1, fullName: 'fixture/project', providerRepositoryId: REPO }, { ...passed, existingCheckRunId: passed.checkRunId, conclusion: 'failure' });
    clock = T0 + 2000;
    await close(pull(), T0 + 1000);
    expect(await records()).toEqual([]);
  });

  it('never writes to GitHub after a merge, even for a row left PENDING, and records only what GitHub shows', async () => {
    gate.putPullRequest(pull());
    await deliver(event(pull(), 'opened'));
    // The pass reached GitHub; the row was left PENDING (as after a lost answer).
    await owner("UPDATE gauntlet_pulls SET publish_state = 'PENDING', check_run_id = NULL, check_run_sha = NULL, published_at = NULL", []);
    const writes = gate.published.length;
    await close(pull(), T0 + 1000);
    expect(gate.published).toHaveLength(writes);
    expect(await records()).toHaveLength(1);
  });

  it('records nothing for a merged pull request GitHub shows no run of ours on, and writes none', async () => {
    const facts = pull({ number: 8, htmlUrl: 'https://github.com/fixture/project/pull/8' });
    gate.putPullRequest({ ...facts, state: 'merged', mergedAt: T0 + 1000 });
    await deliver(event(facts, 'closed', true));
    expect(gate.published).toHaveLength(0);
    expect(await records()).toEqual([]);
  });

  it('records nothing for a quest link added after the merge', async () => {
    const unlinked = pull({ headRef: 'feature/parser', body: 'No quest yet' });
    gate.putPullRequest(unlinked);
    await deliver(event(unlinked, 'opened'));
    expect(gate.published).toHaveLength(0);
    await close(unlinked, T0 + 1000);
    const edited = { ...unlinked, body: `Quest: https://tanduna.test/projects/${SLUG}/tasks/${taskId}`, state: 'merged' as const, mergedAt: T0 + 1000 };
    gate.putPullRequest(edited);
    await deliver(event(edited, 'edited', true));
    expect(gate.published).toHaveLength(0);
    expect(await records()).toEqual([]);
  });

  it('hides a record, row and count together, once its project is private or its quest is superseded', async () => {
    await passThenMerge(1000);
    expect(await records()).toHaveLength(1);
    await owner("UPDATE projects SET visibility = 'PRIVATE' WHERE id = $1", [projectId]);
    expect(await records()).toEqual([]);
    await owner("UPDATE projects SET visibility = 'PUBLIC' WHERE id = $1", [projectId]);
    expect(await records()).toHaveLength(1);
    const supersession = { supersededByTaskId: 'tsk_replacement000', reason: 'Re-planned' };
    await owner('UPDATE tasks SET supersession = $2::jsonb WHERE id = $1', [taskId, JSON.stringify(supersession)]);
    expect(await records()).toEqual([]);
  });

  it('reads the quest only from a details link this app wrote', () => {
    expect(questIdFromDetailsUrl('https://tanduna.com/projects/p/quests/tsk_abcdef12', 'https://tanduna.com/')).toBe('tsk_abcdef12');
    // Checks written before quests moved still earn a record.
    expect(questIdFromDetailsUrl('https://tanduna.com/projects/p/tasks/tsk_abcdef12', 'https://tanduna.com/')).toBe('tsk_abcdef12');
    expect(questIdFromDetailsUrl('https://evil.test/projects/p/tasks/tsk_abcdef12', 'https://tanduna.com')).toBeNull();
    expect(questIdFromDetailsUrl('https://tanduna.com/projects/p/tasks/tsk_abcdef12?x=1', 'https://tanduna.com')).toBeNull();
    expect(questIdFromDetailsUrl(null, 'https://tanduna.com')).toBeNull();
  });

  async function storedRecords(): Promise<Array<{ taskId: string }>> {
    
    const result = await ownerTestPool()!.query<{ task_id: string }>('SELECT task_id FROM quest_records');
    return result.rows.map((row) => ({ taskId: row.task_id }));
  }

  it('rewrites the check when an open pull request names another quest on the same commit, and credits only that quest', async () => {
    const first = pull({ headRef: 'feature/parser', body: `Quest: ${taskId}` });
    gate.putPullRequest(first);
    await deliver(event(first, 'opened'));
    expect(gate.published).toHaveLength(1);
    expect(questIdFromDetailsUrl(gate.published[0]!.detailsUrl, gate.published[0]!.detailsUrl!.split('/projects/')[0]!)).toBe(taskId);
    const second = { ...first, body: `Quest: ${taskIdB}` };
    gate.putPullRequest(second);
    await deliver(event(second, 'edited'));
    expect(gate.published).toHaveLength(2);
    expect(gate.published[1]!.detailsUrl).toMatch(new RegExp(`/quests/${taskIdB}$`));
    await close(second, gate.published[1]!.writtenAt + 1000);
    expect((await records()).map((row) => row.taskId)).toEqual([taskIdB]);
    expect(await storedRecords()).toEqual([{ taskId: taskIdB }]);
  });

  it('stores no record for a legacy quest that was never published through review', async () => {
    await owner("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED', publication_id = NULL, proposal_id = NULL WHERE task_id = $1", [taskId]);
    await passThenMerge(1000);
    expect(await storedRecords()).toEqual([]);
  });

  it('stamps a published run with the time its last provider read finished, not when the read began', async () => {
    let finishedAt = 0;
    const read = gate.readPullRequest.bind(gate);
    gate.readPullRequest = async (...args) => {
      const facts = await read(...args);
      // The live adapter reads state, files and CI one after another; CI may change during that time.
      await new Promise((resolve) => setTimeout(resolve, 5));
      finishedAt = Date.now();
      return facts;
    };
    gate.putPullRequest(pull());
    await deliver(event(pull(), 'opened'));
    expect(gate.published).toHaveLength(1);
    expect(gate.published[0]!.factsReadAt).toBeGreaterThanOrEqual(finishedAt);
  });
});
