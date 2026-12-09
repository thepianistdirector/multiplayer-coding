import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { createGitHubAdapter, createMockPullRequestGate, type MockPullRequestGate, type PullRequestFactsInput } from '@multiplayer/github';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { questIdFromDetailsUrl } from '../src/gauntlet.js';
import { hydrateDatabase } from '../src/models.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import type { TaskPublicationReviewAdapter } from '../src/task-publication-review.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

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
  let app: TestApp;
  let gate: MockPullRequestGate;
  let projectId: string;
  let taskId: string;
  let taskIdB: string;
  let clock: number;

  async function deliver(payload: Record<string, unknown>) {
    const body = JSON.stringify({ ...payload, repository: { id: Number(REPO) } });
    return app.applyGitHubWebhook(sign(body), 'pull_request', body, `rec_${++deliveries}`);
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

  beforeEach(async () => {
    clock = T0;
    gate = createMockPullRequestGate();
    gate.clock = () => clock;
    app = await createTestApp({ adapters: { ...defaultAdapters(), github: createGitHubAdapter({ webhookSecret: SECRET }), pullRequestGate: gate } });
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
    if (app instanceof MultiplayerApp) registerTaskPublicationPersistence(app, async () => {});
    await app.reviewTaskPublication('owner', plan.id);
    await app.openVote('owner', proposal.id);
    await app.decideProposal('owner', proposal.id, true, 'yes');
    await app.claimTask('member', taskId, 'On it');
    await app.claimTask('member', taskIdB, 'On it too');
    const identity = { id: 'sci_member', userId: 'member', provider: 'github' as const, providerUserId: '700', providerNodeId: 'U_700', login: 'member-gh', createdAt: 1, refreshedAt: 1 };
    if (app instanceof MultiplayerApp) {
      app.db.sourceControlIdentities.push(identity);
      for (const row of app.db.repositories) row.providerRepositoryId = REPO;
    } else {
      await owner(
        'INSERT INTO source_control_identities (id, user_id, provider, provider_user_id, provider_node_id, login, created_at, refreshed_at) VALUES ($1,$2,$3,$4,$5,$6,1,1)',
        [identity.id, 'member', 'github', '700', identity.providerNodeId, identity.login],
      );
      await owner('UPDATE repositories SET provider_repository_id = $1', [REPO]);
    }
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
    // A replayed close finds the Record and the quest unchanged.
    await close(pull(), mergedAt);
    expect((await app.getScopedTask(SLUG, taskId, 'owner')).task.status).toBe('DONE');
    expect(await records()).toHaveLength(1);
    // The other quest of the plan is untouched; a merged quest leaves the open board.
    expect((await app.getScopedTask(SLUG, taskIdB, 'owner')).task.status).toBe('CLAIMED');
    expect((await app.listPublicQuests()).map((quest) => quest.task.id)).not.toContain(taskId);
  });

  it('keeps the Record of a quest whose stored supersession is JSON null, and leaves that quest open', async () => {
    if (app instanceof MultiplayerApp) return; // a value only Postgres rows can hold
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
    if (app instanceof MultiplayerApp) app.db.gauntletPulls[0]!.publishState = 'PENDING';
    else await owner("UPDATE gauntlet_pulls SET publish_state = 'PENDING', check_run_id = NULL, check_run_sha = NULL, published_at = NULL", []);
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
    if (app instanceof MultiplayerApp) app.db.projects.find((row) => row.id === projectId)!.visibility = 'PRIVATE';
    else await owner("UPDATE projects SET visibility = 'PRIVATE' WHERE id = $1", [projectId]);
    expect(await records()).toEqual([]);
    if (app instanceof MultiplayerApp) app.db.projects.find((row) => row.id === projectId)!.visibility = 'PUBLIC';
    else await owner("UPDATE projects SET visibility = 'PUBLIC' WHERE id = $1", [projectId]);
    expect(await records()).toHaveLength(1);
    const supersession = { supersededByTaskId: 'tsk_replacement000', reason: 'Re-planned' };
    if (app instanceof MultiplayerApp) app.db.tasks.find((row) => row.id === taskId)!.supersession = supersession as never;
    else await owner('UPDATE tasks SET supersession = $2::jsonb WHERE id = $1', [taskId, JSON.stringify(supersession)]);
    expect(await records()).toEqual([]);
  });

  it('reads the quest only from a details link this app wrote', () => {
    expect(questIdFromDetailsUrl('https://tanduna.com/projects/p/tasks/tsk_abcdef12', 'https://tanduna.com/')).toBe('tsk_abcdef12');
    expect(questIdFromDetailsUrl('https://evil.test/projects/p/tasks/tsk_abcdef12', 'https://tanduna.com')).toBeNull();
    expect(questIdFromDetailsUrl('https://tanduna.com/projects/p/tasks/tsk_abcdef12?x=1', 'https://tanduna.com')).toBeNull();
    expect(questIdFromDetailsUrl(null, 'https://tanduna.com')).toBeNull();
  });


  async function storedRecords(): Promise<Array<{ taskId: string }>> {
    if (app instanceof MultiplayerApp) return app.db.questRecords.map((row) => ({ taskId: row.taskId }));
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
    expect(gate.published[1]!.detailsUrl).toMatch(new RegExp(`/tasks/${taskIdB}$`));
    await close(second, gate.published[1]!.writtenAt + 1000);
    expect((await records()).map((row) => row.taskId)).toEqual([taskIdB]);
    expect(await storedRecords()).toEqual([{ taskId: taskIdB }]);
  });

  it('stores no record for a legacy quest that was never published through review', async () => {
    if (app instanceof MultiplayerApp) app.db.taskPublicationEntries.find((entry) => entry.taskId === taskId)!.state = 'LEGACY_UNREVIEWED';
    else await owner("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED', publication_id = NULL, proposal_id = NULL WHERE task_id = $1", [taskId]);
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


describe('file-backed Records saved before merged quests closed (TD-306)', () => {
  it('close their open quest on load, and leave a superseded one alone', () => {
    const task = (id: string, extra: Record<string, unknown> = {}) => ({ id, projectId: 'prj_1', status: 'CLAIMED', claim: { userId: 'member' }, ...extra });
    const record = (taskId: string) => ({ id: `qrec_${taskId}`, userId: 'member', projectId: 'prj_1', taskId, provider: 'github', providerRepositoryId: '42', pullNumber: 1, htmlUrl: 'u', mergedSha: 's', mergedAt: 2, recordedAt: 3 });
    const db = hydrateDatabase({
      tasks: [task('tsk_a'), task('tsk_b', { supersession: { kind: 'closed' } }), task('tsk_c')],
      questRecords: [record('tsk_a'), record('tsk_b')],
    } as never);
    expect(db.tasks.map((row) => [row.id, row.status])).toEqual([['tsk_a', 'DONE'], ['tsk_b', 'CLAIMED'], ['tsk_c', 'CLAIMED']]);
    expect(db.tasks[0]!.claim).toMatchObject({ userId: 'member' });
  });
});
