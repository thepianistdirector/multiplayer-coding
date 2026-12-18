import { PlanHistoryFixture } from '../helpers/history/app.js';
import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { PgApp, seedApp } from '../../src/index.js';
import type { AppContract } from '../../src/contract.js';
import * as ids from '../../src/ids.js';
import { prepareTaskPlanningFixture } from '../helpers/task-planning-fixture.js';
import { insertUser, openPgHarness, PG_ENABLED, projectInput, resetHarness, type PgHarness } from './harness.js';
import { connectTestRepository } from '../helpers/test-app.js';

const removed = [
  'createProposal', 'updateProposalAnalysis', 'openVote', 'vote', 'decideProposal',
  'getScopedProposal', 'getScopedProposalView', 'listProjectProposals',
  'getTaskPublicationDraft', 'saveTaskPublicationDraft', 'submitTaskPublicationDraft',
  'submitTaskPublication', 'reviewTaskPublication', 'getTaskPublication',
] as const;
const fields: TaskRevisionFields = {
  title: 'Read a trail map', goal: 'Read saved routes offline.', body: 'Use the map with a keyboard.',
  acceptanceCriteria: ['The full path is visible.'], repositoryId: null, baseSha: null,
  allowedPaths: ['docs/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'draft_pull_request',
};

describe.skipIf(!PG_ENABLED)('the shipping quest publisher and historical plans', () => {
  let harness: PgHarness;
  let app: PgApp;
  beforeAll(async () => { harness = await openPgHarness(); });
  beforeEach(async () => {
    await resetHarness(harness);
    // Test the public runtime with its own adapters, never through a fixture subclass.
    app = new PgApp({ pool: harness.app.pool, servicePool: harness.app.servicePool });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  afterAll(async () => { await harness?.close(); });

  it('exposes only direct publishing on a fresh runtime', async () => {
    expectTypeOf<Extract<keyof AppContract | keyof PgApp, typeof removed[number]>>().toBeNever();
    expect(removed.filter(key => key in app)).toEqual([]);
    const server = await import('../../src/index.js');
    expect('createTaskPublicationReviewAdapter' in server).toBe(false);
  });

  it('publishes, lists, claims and reads the brief without creating any poll or plan rows', async () => {
    await seedApp(app);
    const project = await app.getProjectBySlug('neon-colony', 'usr_bob');
    await connectTestRepository(project.id, 'usr_bob');
    const task = await app.createTask('usr_bob', project.id, fields, { sizeClass: 'S', publish: true });
    const visible = await app.searchPublicQuests({ q: fields.title, available: true, limit: 10, offset: 0 });
    expect(visible.quests.map(q => q.task.id)).toContain(task.id);
    expect((await app.getTaskWorkBrief(project.slug, task.id, null)).markdown).toContain(fields.title);
    expect(await app.claimTask('usr_bob', task.id)).toMatchObject({ status: 'CLAIMED' });
    const entry = await harness.owner.query('SELECT state, proposal_id, publication_id FROM task_publication_entries WHERE task_id=$1', [task.id]);
    expect(entry.rows).toEqual([{ state: 'PUBLISHED', proposal_id: null, publication_id: null }]);
    for (const table of ['proposals', 'votes', 'task_publication_drafts', 'task_publications']) {
      expect((await harness.owner.query('SELECT 1 FROM ' + table + ' LIMIT 1')).rows, table).toEqual([]);
    }
  });

  it('reads the exact persisted pre-retirement rows and enforces their original visibility', async () => {
    // Freeze application-generated timestamps and identities. Keep the real PG roles and triggers.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T12:00:00Z'));
    let counter = 0;
    vi.spyOn(ids, 'createId').mockImplementation(prefix => prefix + '_' + (++counter).toString(16).padStart(32, '0'));
    const former = new PlanHistoryFixture(harness.app);
    await insertUser(harness.owner, { id: 'owner', email: 'publisher@local.test', username: 'publisher' });
    const project = await app.createSeedProject('owner', projectInput('saved-map'));
    // Membership is stamped by PostgreSQL, outside the JS clock. Freeze that input too.
    await harness.owner.query("UPDATE project_members SET created_at=$1 WHERE project_id=$2 AND user_id='owner'", [Date.now(), project.id]);
    const first = await app.createTask('owner', project.id, fields);
    const other = await app.createTask('owner', project.id, { ...fields, title: 'Check the compass' });
    await prepareTaskPlanningFixture(former, project, [first, other], harness.owner);
    const poll = await former.createProposal('owner', project.id, 'Map plan', 'Saved decisions');
    const draft = await former.saveTaskPublicationDraft('owner', project.id, {
      proposalId: poll.id, expectedRevision: null, plan: {
        waves: [{ name: 'Routes', taskIds: [first.id] }, { name: 'Directions', taskIds: [other.id], startsOn: '2026-10-20' }],
        optionKey: 'yes', unassignedTaskIds: [], dependencies: [{ taskId: other.id, dependsOnTaskIds: [first.id] }],
      },
    });
    const submission = await former.submitTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedDraftRevision: draft.revision });
    await expect(app.getScopedTask(project.slug, other.id, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    Object.assign(former.adapters, { taskPublicationReview: {
      mode: 'responses', async review() {
        return { requestId: submission.request.requestId, snapshotHash: submission.request.snapshotHash,
          scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1, summary: 'Synthetic lifecycle',
          limitations: ['Offline test only'], findings: [], evidence: { kind: 'provider', responseId: 'fixture',
            requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
      },
    } });
    await former.reviewTaskPublication('owner', submission.id);
    await former.openVote('owner', poll.id);
    await former.vote('owner', poll.id, 'yes');
    await former.decideProposal('owner', poll.id, true, 'yes');
    const view = await app.getScopedTaskView(project.slug, other.id, null);
    expect(view.task.publication).toMatchObject({
      state: 'PUBLISHED', snapshotHash: submission.request.snapshotHash,
      wave: { name: 'Directions', position: 2, startsOn: '2026-10-20' }, dependsOnTaskIds: [first.id],
    });
    expect((await app.getTaskWorkBrief(project.slug, other.id, null)).markdown).toContain('2. Directions');
    // Canonical row digests captured on #301 before isolation. Exclude the monotonic,
    // database-wide invalidation counter only. All IDs, payloads, bindings and states stay in scope.
    const persisted: Record<string, string[]> = {};
    for (const table of ['proposals', 'proposal_options', 'votes', 'task_publication_drafts', 'task_publications', 'task_publication_entries', 'tasks']) {
      const { rows } = await harness.owner.query<{ payload: string }>(
        `SELECT (to_jsonb(t) - 'quest_plan_generation')::text COLLATE "C" AS payload FROM ${table} t ORDER BY payload`,
      );
      persisted[table] = rows.map(({ payload }) => createHash('sha256').update(payload).digest('hex'));
    }
    expect(persisted).toEqual({
      proposal_options: [
        'bd7540afcc238a9c38396e12897b9b4a51f558f2dd05dae6f5d0339e6f8c6955',
        '0bff9578ee0573c81936d04cf7fc5d22db80afd879dd3f3ec366eed45ffeb6ad',
      ],
      proposals: [
        'eb9375bcb1333f4e5b65fa496cbd688368af7cb8c268da21d51cfa0162eeeabb',
      ],
      task_publication_drafts: [
        '494d503a0ec2e8747b35944866249879627e61785a1dc40025ecdd8d4385e596',
      ],
      task_publication_entries: [
        '984b396c0578d2944bee50a99cdf99852f2314301d1216f2801c0b0f8bddb045',
        'ab7eb299f12e0b07051ca85d04084fc4e3b23a161aa50e07318ef4da23d3eab2',
      ],
      task_publications: [
        '878c2863830397228ee51889c2ee6720b295ef7ebbbf5cd375aec6b57c20044d',
      ],
      tasks: [
        '93f66ca8435babacd83114294e625c40a2fdf183ee48e87c380a95aa8a06ce85',
        '394d328fedcb3a5c9132e82f383be547df7e45728de8c41c73b61dba4fb92080',
      ],
      votes: [
        '0855007b1250a91673f78c9c6fb6890d8394508e89848f2254c534d8b0823bab',
      ],
    });
  });
});
