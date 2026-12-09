import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import type { Task, TaskModelRequirement } from '../src/models.js';
import type { TaskPublication } from '../src/task-publication-types.js';
import { parseSupersedeLegacyTaskInput, type SupersedeLegacyTaskInput } from '../src/task-supersession.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = { title: 'Original legacy instructions', goal: '  Keep the old goal.\r\n ', body: '## Original\r\n\r\n  Retain every byte.  ', acceptanceCriteria: ['First result', ' Second result '], repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: ['generated/**'], requiredCommands: ['echo ordinary fixture'], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'draft_pull_request' };
const requirement: TaskModelRequirement = { allowed: [{ provider: 'fixture', model: 'fixture-model', minEffort: 'high' }], note: 'Saved model instructions' };
const slug = 'legacy-supersession';
const expected = (task: Task): SupersedeLegacyTaskInput['expected'] => ({ revisionId: task.revisionId, revisionHash: task.revisionHash, status: task.status as 'BACKLOG' | 'READY', modelRequirement: task.modelRequirement });
const originalContent = (task: Task) => ({ title: task.title, fields: task.fields, revision: task.revision, revisionId: task.revisionId, revisionHash: task.revisionHash, modelRequirement: task.modelRequirement, createdAt: task.createdAt });

describe('ordinary legacy task supersession', () => {
  let app: TestApp;
  let projectId: string;
  let old: Task;
  let plan: TaskPublication;
  let input: SupersedeLegacyTaskInput;
  async function legacy(task: Task) {
    if (app instanceof MultiplayerApp) Object.assign(app.db.taskPublicationEntries.find(row => row.taskId === task.id)!, { state: 'LEGACY_UNREVIEWED', publicationId: null });
    else await ownerTestPool()!.query("UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED', publication_id=NULL, proposal_id=NULL WHERE task_id=$1", [task.id]);
  }
  async function stored() { return (await app.getScopedTask(slug, old.id, 'owner')).task; }
  async function planChange(changes: Partial<Pick<TaskPublication, 'status' | 'publishedAt' | 'review'>>) {
    if (app instanceof MultiplayerApp) Object.assign(app.db.taskPublications.find(row => row.id === plan.id)!, changes);
    else for (const [key, value] of Object.entries(changes)) {
      const columns: Record<string,string> = { status: 'status', publishedAt: 'published_at', review: 'review' };
      await ownerTestPool()!.query(`UPDATE task_publications SET ${columns[key]}=$2${key === 'review' ? '::jsonb' : ''} WHERE id=$1`, [plan.id, key === 'review' ? JSON.stringify(value) : value]);
    }
  }
  async function setStatus(status: Task['status']) {
    if (app instanceof MultiplayerApp) app.db.tasks.find(row => row.id === old.id)!.status = status;
    else await ownerTestPool()!.query('UPDATE tasks SET status=$2 WHERE id=$1', [old.id, status]);
  }
  beforeEach(async () => {
    const adapters = defaultAdapters();
    // Deterministic provider-shaped transcript fixture only; no actual review/provider invocation.
    adapters.taskPublicationReview = { mode: 'responses', async review(request) { return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1, summary: 'Synthetic publication fixture, not actual review.', limitations: ['No provider called.'], findings: [], evidence: { kind: 'provider', responseId: 'fixture-response', requestedModel: 'fixture-model', model: 'fixture-model', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } }; } };
    app = await createTestApp({ adapters });
    for (const id of ['owner', 'maintainer', 'member']) await app.createSeedUser({ id, email: `${id}@supersession.test`, username: `sup_${id}`, displayName: id, password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'LOCAL legacy supersession fixture', slug, tagline: 'Planning fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
    projectId = project.id;
    await app.joinCommunity('member', projectId);
    await app.joinCommunity('maintainer', projectId);
    if (app instanceof MultiplayerApp) app.db.projectMembers.find(row => row.userId === 'maintainer')!.role = 'MAINTAINER';
    else await ownerTestPool()!.query("UPDATE project_members SET role='MAINTAINER' WHERE project_id=$1 AND user_id='maintainer'", [projectId]);
    old = await app.createTask('owner', projectId, fields);
    await legacy(old);
    await app.setTaskModelRequirement('owner', old.id, requirement);
    old = structuredClone(await stored());
    const replacement = await app.createTask('owner', projectId, { ...fields, title: 'Replacement draft instructions' });
    await preparePublicationReadFixture(app, { id: projectId }, [replacement]);
    const poll = await app.createProposal('owner', projectId, 'Replacement plan', 'A separately reviewed and approved replacement plan.');
    const option = (await app.getScopedProposalView(slug, poll.id, 'owner')).options[0]!.key;
    plan = await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: option, taskIds: [replacement.id] });
    await app.reviewTaskPublication('owner', plan.id);
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, option);
    plan = await app.getTaskPublication(slug, plan.id, 'owner');
    input = { taskId: old.id, expected: expected(old), replacementPublicationId: plan.id, reason: '  Replaced by the newly published plan.\r\nOriginal instructions kept.  ' };
  });

  it('records one planning closure with exact content, durable readback and stable retries', async () => {
    const legacyOverview = await app.listPublicProjectOverview(slug, null);
    expect(legacyOverview.tasks.find(row => row.id === old.id)).toEqual((await app.listProjectTasks(slug, null)).tasks.find(row => row.id === old.id));
    expect(legacyOverview.tasks.find(row => row.id === old.id)?.publication?.state).toBe('LEGACY_UNREVIEWED');
    const result = await app.supersedeLegacyTask('maintainer', slug, input);
    expect(result.status).toBe('CANCELLED');
    expect(originalContent(result)).toEqual(originalContent(old));
    expect(result.supersession).toMatchObject({ replacementPublicationId: plan.id, replacementProposalId: plan.proposalId, replacementSnapshotHash: plan.request.snapshotHash, replacementPlanTitle: plan.request.snapshot.approval.title, previousStatus: old.status, taskRevisionId: old.revisionId, taskRevisionHash: old.revisionHash, reason: input.reason, createdBy: 'maintainer' });
    expect(await stored()).toEqual(result);
    expect(await app.supersedeLegacyTask('maintainer', slug, input)).toEqual(result);
    await expect(app.supersedeLegacyTask('owner', slug, { ...input, reason: 'Different reason' })).rejects.toMatchObject({ code: 'CONFLICT' });
    const detail = await app.getScopedTaskView(slug, old.id, null);
    expect(detail.task.supersession).toEqual(result.supersession);
    expect(detail.task.publication?.state).toBe('LEGACY_UNREVIEWED');
    expect(detail.task.publication?.publicationId).toBeNull();
    const overview = await app.listPublicProjectOverview(slug, null);
    expect(overview.tasks.find(row => row.id === old.id)).toEqual((await app.listProjectTasks(slug, null)).tasks.find(row => row.id === old.id));
    expect(overview.tasks.find(row => row.id === old.id)?.supersession).toEqual(result.supersession);
    expect((await app.listProjectTaskPage(slug, null, { view: 'closed' })).tasks.find(row => row.id === old.id)?.supersession).toEqual(result.supersession);
    expect((await app.listProjectTaskPage(slug, null, { view: 'open' })).tasks.some(row => row.id === old.id)).toBe(false);
    const brief = await app.getTaskWorkBrief(slug, old.id, null);
    expect(brief.markdown).toContain('Superseded, not completed');
    expect(brief.markdown).toContain(fields.body);
    expect(brief.markdown).toContain(input.reason);
    expect(brief.markdown).toContain(`/p/${slug}/proposals/${plan.proposalId}`);
    expect(await app.getTaskPublication(slug, plan.id, null)).toEqual(plan);
    if (app instanceof MultiplayerApp) {
      const dir = await mkdtemp(path.join(tmpdir(), 'supersession-'));
      try { const file = path.join(dir, 'app.json'); await persistDatabase(app.db, file); const reloaded = new MultiplayerApp(await loadDatabase(file), app.adapters); expect((await reloaded.getScopedTask(slug, old.id, null)).task).toEqual(result); } finally { await rm(dir, { recursive: true, force: true }); }
    }
  });

  it('refuses ordinary claims and later instruction or model changes without rewriting history', async () => {
    const result = await app.supersedeLegacyTask('owner', slug, input);
    await expect(app.claimTask('member', old.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.updateTask('owner', old.id, { ...fields, body: 'Overwrite' }, old.revision)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.setTaskModelRequirement('owner', old.id, null, requirement)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(await stored()).toEqual(result);
  });

  it('requires current complete expectations and allows only one distinct concurrent closure', async () => {
    for (const changed of [ { ...input.expected, revisionId: 'stale' }, { ...input.expected, revisionHash: 'stale' }, { ...input.expected, status: 'BACKLOG' as const }, { ...input.expected, modelRequirement: null } ]) {
      await expect(app.supersedeLegacyTask('owner', slug, { ...input, expected: changed })).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(originalContent(await stored())).toEqual(originalContent(old)); expect((await stored()).supersession ?? null).toBeNull();
    }
    const results = await Promise.allSettled([app.supersedeLegacyTask('owner', slug, input), app.supersedeLegacyTask('owner', slug, { ...input, reason: 'Different concurrent closure' })]);
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(row => row.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } });
  });

  it('has exactly one winner when an ordinary member claim races planning supersession', async () => {
    const results = await Promise.allSettled([app.claimTask('member', old.id), app.supersedeLegacyTask('owner', slug, input)]);
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1);
    const current = await stored();
    expect(['CLAIMED','CANCELLED']).toContain(current.status);
    expect(Boolean(current.claim)).toBe(!current.supersession);
    expect(originalContent(current)).toEqual(originalContent(old));
  });

  it('rejects ordinary member authority and all nonlegacy or currently active originals', async () => {
    await expect(app.supersedeLegacyTask('member', slug, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    for (const state of ['DRAFT','SUBMITTED','PUBLISHED'] as const) {
      if (app instanceof MultiplayerApp) Object.assign(app.db.taskPublicationEntries.find(row => row.taskId === old.id)!, { state, publicationId: state === 'DRAFT' ? null : plan.id });
      else await ownerTestPool()!.query('UPDATE task_publication_entries SET state=$2, publication_id=$3, proposal_id=$4 WHERE task_id=$1', [old.id, state, state === 'DRAFT' ? null : plan.id, state === 'DRAFT' ? null : plan.proposalId]);
      await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    }
    await legacy(old);
    for (const status of ['CLAIMED','IN_PROGRESS','BLOCKED','IN_REVIEW','DONE','CANCELLED'] as const) {
      await setStatus(status);
      await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'CONFLICT' });
      expect((await stored()).supersession ?? null).toBeNull();
    }
  });

  it('requires the actually published bound reviewed option, never a readable or unrelated plan', async () => {
    for (const status of ['SUBMITTED','REVIEWED','REJECTED'] as const) {
      await planChange({ status });
      await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    }
    await planChange({ status: 'PUBLISHED', publishedAt: null });
    await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await planChange({ publishedAt: plan.publishedAt });
    if (plan.review.status !== 'PASSED') throw new Error('Expected transcript fixture pass');
    for (const review of [{ ...plan.review, evidence: { ...plan.review.evidence, kind: 'fixture' as const } as typeof plan.review.evidence }, { ...plan.review, scope: 'NOT_A_TEXTUAL_REVIEW' as never }]) {
      await planChange({ review });
      await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    }
    await planChange({ review: plan.review });
    if (app instanceof MultiplayerApp) app.db.proposals.find(row => row.id === plan.proposalId)!.approvedOptionKey = null;
    else await ownerTestPool()!.query('UPDATE proposals SET approved_option_key=NULL WHERE id=$1', [plan.proposalId]);
    await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    const other = await app.createSeedProject('owner', { name: 'Other public fixture', slug: 'other-public-fixture', tagline: '', descriptionMarkdown: '', kind: 'OPEN_SOURCE', visibility: 'PUBLIC' });
    const otherTask = await app.createTask('owner', other.id, fields); await legacy(otherTask);
    await expect(app.supersedeLegacyTask('owner', other.slug, { ...input, taskId: otherTask.id, expected: expected(otherTask) })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await stored()).supersession ?? null).toBeNull();
  });

  it('rejects any saved slot or manifest history without running or modifying it', async () => {
    // Explicit inert storage fixtures; no execution/runner/slot API is invoked.
    if (app instanceof MultiplayerApp) app.db.buildSlots.push({ id: 'historical-slot', projectId, title: 'Completed fixture', taskId: old.id, status: 'COMPLETED', createdAt: 1 });
    else await ownerTestPool()!.query("INSERT INTO build_slots(id,project_id,title,task_id,status,created_at) VALUES('historical-slot',$1,'Completed fixture',$2,'COMPLETED',1)", [projectId, old.id]);
    await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    if (app instanceof MultiplayerApp) { app.db.buildSlots = []; app.db.manifests.push({ id: 'historical-manifest', digest: 'fixture', manifest: { taskId: old.id } as never }); }
    else { await ownerTestPool()!.query("DELETE FROM build_slots WHERE id='historical-slot'"); await ownerTestPool()!.query("INSERT INTO manifests(id,digest,manifest) VALUES('historical-manifest','fixture',$1::jsonb)", [JSON.stringify({ taskId: old.id })]); }
    await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await stored()).supersession ?? null).toBeNull();
  });

  it('rejects historical pledges and runs through inert stored fixtures', async () => {
    // No runner, pledge acceptance, lease or execution entry point is exercised.
    if (app instanceof MultiplayerApp) {
      app.db.pledges.push({ id: 'old-pledge', taskId: old.id, status: 'COMPLETED' } as never);
    } else {
      await ownerTestPool()!.query("INSERT INTO runners(id,ownership,owner_user_id,name,status,public_key,created_at) VALUES('history-runner','PERSONAL','owner','Inert fixture','REVOKED','fixture',1)");
      await ownerTestPool()!.query("INSERT INTO pledges(id,project_id,task_id,task_revision_hash,runner_id,contributor_id,adapter,capability_label,max_duration_ms,max_attempts,network_policy,status,signature,expires_at,created_at) VALUES('old-pledge',$1,$2,$3,'history-runner','owner','simulated','Inert fixture',1,1,'none','COMPLETED','fixture',1,1)", [projectId, old.id, old.revisionHash]);
    }
    await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    if (app instanceof MultiplayerApp) app.db.runs.push({ id: 'old-run', taskId: old.id, status: 'COMPLETED' } as never);
    else await ownerTestPool()!.query("INSERT INTO runs(id,project_id,task_id,pledge_id,runner_id,status,created_at) VALUES('old-run',$1,$2,'old-pledge','history-runner','COMPLETED',1)", [projectId, old.id]);
    await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await stored()).supersession ?? null).toBeNull();
  });

  it('closes an eligible backlog task while preserving a Unicode reason', async () => {
    await setStatus('BACKLOG');
    const reason = '🌱'.repeat(2000);
    const result = await app.supersedeLegacyTask('owner', slug, { ...input, expected: { ...input.expected, status: 'BACKLOG' }, reason });
    expect(result.status).toBe('CANCELLED'); expect(result.supersession?.previousStatus).toBe('BACKLOG'); expect(result.supersession?.reason).toBe(reason);
  });

  it('validates exact input without trimming reason or altering task state', async () => {
    expect(parseSupersedeLegacyTaskInput(input)).toEqual(input);
    for (const invalid of [{ ...input, reason: ' ' }, { ...input, reason: 'x'.repeat(2001) }, { ...input, reason: '\0' }, { ...input, status: 'DONE' }, { ...input, expected: { ...input.expected, modelRequirement: {} } }]) {
      await expect(app.supersedeLegacyTask('owner', slug, invalid as SupersedeLegacyTaskInput)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(originalContent(await stored())).toEqual(originalContent(old)); expect((await stored()).supersession ?? null).toBeNull();
    }
  });

  it.skipIf(process.env.TEST_PG === '1')('rechecks the file task after an awaited capability read without partial mutation', async () => {
    if (!(app instanceof MultiplayerApp)) throw new Error('File fixture required');
    const original = app.capabilitiesFor.bind(app);
    let release!: () => void; let reached!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { reached = resolve; });
    let first = true;
    app.capabilitiesFor = async (...args: Parameters<typeof original>) => { const caps = await original(...args); if (first) { first = false; reached(); await gate; } return caps; };
    const pending = app.supersedeLegacyTask('owner', slug, input);
    await started;
    await app.setTaskModelRequirement('owner', old.id, { ...requirement, note: 'Saved while closure awaited' }, requirement);
    const newer = structuredClone(await stored());
    release();
    await expect(pending).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await stored()).toEqual(newer);
  });

  it.skipIf(process.env.TEST_PG !== '1')('rolls back status and annotation on a final database write failure', async () => {
    const pool = ownerTestPool()!;
    await pool.query("CREATE FUNCTION supersession_fixture_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Ordinary supersession rollback fixture'; END $$");
    await pool.query('CREATE TRIGGER supersession_fixture_failure AFTER UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION supersession_fixture_failure()');
    try { await expect(app.supersedeLegacyTask('owner', slug, input)).rejects.toThrow('Ordinary supersession rollback fixture'); expect(await stored()).toEqual(old); }
    finally { await pool.query('DROP TRIGGER supersession_fixture_failure ON tasks'); await pool.query('DROP FUNCTION supersession_fixture_failure()'); }
  });

  it.skipIf(process.env.TEST_PG !== '1')('adds nullable metadata to existing rows without changing legacy tasks or revisions', async () => {
    const client = await ownerTestPool()!.connect();
    try {
      await client.query('BEGIN');
      const before = (await client.query('SELECT to_jsonb(t)-\'supersession\' AS row FROM tasks t ORDER BY id')).rows;
      await client.query('DROP TRIGGER task_supersession_guard ON tasks');
      await client.query('DROP FUNCTION guard_task_supersession()');
      await client.query('DROP FUNCTION supersede_legacy_task_guarded(text,text,jsonb,text,text,bigint)');
      await client.query('ALTER TABLE tasks DROP COLUMN supersession');
      await client.query(await readFile(new URL('../../db/migrations/0040_task_planning_supersession.sql', import.meta.url), 'utf8'));
      expect((await client.query('SELECT to_jsonb(t)-\'supersession\' AS row FROM tasks t ORDER BY id')).rows).toEqual(before);
      expect((await client.query('SELECT count(*)::int AS n FROM tasks WHERE supersession IS NOT NULL')).rows[0].n).toBe(0);
      await client.query('ROLLBACK');
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  });
});
