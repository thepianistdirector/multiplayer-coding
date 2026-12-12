import { createHistoryApp, type PlanHistoryFixture } from './helpers/history/app.js';
import { prepareTaskPlanningFixture } from './helpers/task-planning-fixture.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { createTaskPublicationReviewRequest, hashTaskPublicationSnapshot, type TaskPublicationReviewAdapter, type TaskPublicationSnapshotV1, type TaskPublicationSnapshotV2 } from './helpers/history/review.js';
import type { SaveTaskPublicationDraftInput } from './helpers/history/history-types.js';

const fields: TaskRevisionFields = { title: 'Wave task', goal: 'Explain the agreed work', body: 'Saved instructions', acceptanceCriteria: ['Copy is clear'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };
// Synthetic transcript exercises lifecycle only; no actual model is called.
const reviewer: TaskPublicationReviewAdapter = { mode: 'responses', async review(request) {
  return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1, summary: 'Synthetic', limitations: ['Fixture only'], findings: [], evidence: { kind: 'provider', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
} };

describe('ordinary named-wave draft lifecycle', () => {
  let app: PlanHistoryFixture;
  let projectId: string;
  let proposalId: string;
  let tasks: string[];
  let input: SaveTaskPublicationDraftInput;
  beforeEach(async () => {
    app = await createHistoryApp();
    await app.createSeedUser({ id: 'owner', email: 'waves@local.test', username: 'waveowner', displayName: 'Owner', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Wave fixture', slug: 'waves', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    projectId = project.id;
    tasks = [];
    for (const title of ['One', 'Two', 'Three']) tasks.push((await app.createTask('owner', projectId, { ...fields, title })).id);
    await prepareTaskPlanningFixture(app, project, await Promise.all(tasks.map(async id => (await app.getScopedTask('waves', id, 'owner')).task)));
    proposalId = (await app.createProposal('owner', projectId, 'Plan waves', 'Frozen choice context')).id;
    input = { proposalId, expectedRevision: null, plan: { optionKey: 'yes', waves: [{ name: '  Foundation  ', taskIds: [tasks[0]!] }, { name: 'Launch', taskIds: [tasks[1]!] }], unassignedTaskIds: [tasks[2]!], dependencies: [{ taskId: tasks[1]!, dependsOnTaskIds: [tasks[0]!] }] } };
  });

  it('saves named order and server IDs, reloads, rejects stale writes/submission without partial mutation', async () => {
    expect(await app.getTaskPublicationDraft('waves', proposalId, 'owner')).toBeNull();
    const first = await app.saveTaskPublicationDraft('owner', projectId, input);
    expect(first.revision).toBe(1); expect(first.plan.waves[0]!.name).toBe('Foundation');
    expect(first.plan.waves.map((wave) => wave.id).every(Boolean)).toBe(true);
    expect(await app.getTaskPublicationDraft('waves', proposalId, 'owner')).toEqual(first);
    const plan = structuredClone(first.plan); plan.waves.reverse(); plan.waves[0]!.name = 'Release';
    const second = await app.saveTaskPublicationDraft('owner', projectId, { proposalId, expectedRevision: 1, plan });
    expect(second.plan.waves[0]!.id).toBe(first.plan.waves[1]!.id);
    await expect(app.saveTaskPublicationDraft('owner', projectId, { proposalId, expectedRevision: 1, plan: first.plan })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(app.submitTaskPublicationDraft('owner', projectId, { proposalId, expectedDraftRevision: 1 })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await app.getTaskPublicationDraft('waves', proposalId, 'owner')).toEqual(second);
    expect((await app.getScopedProposalView('waves', proposalId, 'owner')).publicationId).toBeNull();
    
  });

  it('freezes version3 requirements and waves for review, exact approval and consistent task/brief readback', async () => {
    const draft = await app.saveTaskPublicationDraft('owner', projectId, input);
    const submitted = await app.submitTaskPublicationDraft('owner', projectId, { proposalId, expectedDraftRevision: draft.revision });
    const snapshot = submitted.request.snapshot;
    expect(snapshot.schemaVersion).toBe(3);
    if (snapshot.schemaVersion !== 3) throw new Error('Expected V3');
    expect(snapshot.waves).toEqual(draft.plan.waves.map(({ id, name }) => ({ id, name })));
    expect(snapshot.tasks.map((task) => task.waveId)).toEqual([draft.plan.waves[0]!.id, draft.plan.waves[1]!.id, null]);
    expect((await app.reviewTaskPublication('owner', submitted.id)).review.status).toBe('PENDING');
    await expect(app.openVote('owner', proposalId)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.saveTaskPublicationDraft('owner', projectId, { proposalId, expectedRevision: draft.revision, plan: draft.plan })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    await app.reviewTaskPublication('owner', submitted.id);
    await app.openVote('owner', proposalId);
    await expect(app.decideProposal('owner', proposalId, true, 'no')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await app.decideProposal('owner', proposalId, true, 'yes');
    const view = await app.getScopedTaskView('waves', tasks[1]!, null);
    expect(view.task.publication?.wave).toEqual({ id: draft.plan.waves[1]!.id, name: 'Launch', position: 2 });
    expect((await app.getTaskWorkBrief('waves', tasks[1]!, null)).markdown).toContain('## Wave\n\n```text\n2. Launch\n```');
    expect((await app.getScopedTaskView('waves', tasks[2]!, null)).task.publication?.wave).toBeNull();
    const final = await app.getTaskPublication('waves', submitted.id, null);
    expect(final.request).toEqual(submitted.request);
    expect(await app.submitTaskPublicationDraft('owner', projectId, { proposalId, expectedDraftRevision: draft.revision })).toEqual(final);
  });

  it.each(['detail', 'brief'])('loads only the selected placement for a %s, including wave dates and prerequisites', async (read) => {
    const dates = { startsOn: '2027-03-01', endsOn: '2027-03-15' };
    const marker = 'Unrelated quest instructions must stay in Postgres';
    const unrelated = (await app.getScopedTask('waves', tasks[2]!, 'owner')).task;
    await app.updateTask('owner', unrelated.id, { ...unrelated.fields, body: marker }, unrelated.revision);
    const draft = await app.saveTaskPublicationDraft('owner', projectId, {
      ...input, plan: { ...input.plan, waves: input.plan.waves.map((wave, i) => i === 1 ? { ...wave, ...dates } : wave) },
    });
    const submitted = await app.submitTaskPublicationDraft('owner', projectId, { proposalId, expectedDraftRevision: draft.revision });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    await app.reviewTaskPublication('owner', submitted.id);
    await app.openVote('owner', proposalId);
    await app.decideProposal('owner', proposalId, true, 'yes');
    expect(JSON.stringify(submitted.request)).toContain(marker);

    // Observe real query results. A small HTTP response alone cannot tell us what crossed the database connection.
    const calls = vi.spyOn(pg.Client.prototype, 'query');
    try {
      if (read === 'detail') {
        const view = await app.getScopedTaskView('waves', tasks[1]!, null);
        expect(view.task.publication).toMatchObject({
          wave: { ...dates, name: 'Launch', position: 2, id: draft.plan.waves[1]!.id },
          roadmapPosition: 2, dependsOnTaskIds: [tasks[0]], snapshotHash: submitted.request.snapshotHash,
          state: 'PUBLISHED', reviewStatus: 'PASSED', reviewEvidenceKind: 'provider',
        });
      } else {
        const brief = await app.getTaskWorkBrief('waves', tasks[1]!, 'owner');
        expect(brief.markdown).toContain('2. Launch');
        expect(brief.markdown).toContain(tasks[0]);
      }
      const results = await Promise.all(calls.mock.results.map(({ value }) => value)) as unknown as { rows: unknown[] }[];
      const received = JSON.stringify(results.flatMap((result) => result.rows));
      expect(received).toContain(tasks[1]);
      expect(received.includes(marker)).toBe(false);
      expect(received.includes(tasks[2]!)).toBe(false);
    } finally {
      calls.mockRestore();
    }
  });

  it('rejects malformed assignments and empty submission while allowing an editable empty wave', async () => {
    const bad = structuredClone(input); bad.plan.unassignedTaskIds.push(tasks[0]!);
    await expect(app.saveTaskPublicationDraft('owner', projectId, bad)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await app.getTaskPublicationDraft('waves', proposalId, 'owner')).toBeNull();
    const missing = structuredClone(input); missing.plan.waves[0]!.taskIds = ['missing']; missing.plan.dependencies = [];
    await expect(app.saveTaskPublicationDraft('owner', projectId, missing)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const empty = await app.saveTaskPublicationDraft('owner', projectId, { ...input, plan: { optionKey: null, waves: [{ name: 'Planning', taskIds: [] }], unassignedTaskIds: [], dependencies: [] } });
    await expect(app.submitTaskPublicationDraft('owner', projectId, { proposalId, expectedDraftRevision: empty.revision })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await app.getTaskPublicationDraft('waves', proposalId, 'owner')).toEqual(empty);
  });

  it('keeps preparation names scoped to maintainers until publication review', async () => {
    await app.saveTaskPublicationDraft('owner', projectId, input);
    await expect(app.getTaskPublicationDraft('waves', proposalId, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'wavemember', displayName: 'Member', password: 'password123' });
    await app.joinCommunity('member', projectId);
    await expect(app.getTaskPublicationDraft('waves', proposalId, 'member')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await app.getScopedProposalView('waves', proposalId, 'member')).proposal).not.toHaveProperty('plan');
    expect((await app.getTaskPublicationDraft('waves', proposalId, 'owner'))?.plan.waves[0]?.name).toBe('Foundation');
  });

  it('allows one winner for competing revision saves and leaves the saved winner intact', async () => {
    const first = await app.saveTaskPublicationDraft('owner', projectId, input);
    const results = await Promise.allSettled(['A', 'B'].map((name) => {
      const plan = structuredClone(first.plan); plan.waves[0]!.name = name;
      return app.saveTaskPublicationDraft('owner', projectId, { proposalId, expectedRevision: 1, plan });
    }));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const winner = results.find((result) => result.status === 'fulfilled');
    if (winner?.status !== 'fulfilled') throw new Error('Expected winner');
    expect(await app.getTaskPublicationDraft('waves', proposalId, 'owner')).toEqual(winner.value);
  });

  it('serializes save versus submit so stale wave edits cannot enter a frozen snapshot', async () => {
    const draft = await app.saveTaskPublicationDraft('owner', projectId, input);
    const plan = structuredClone(draft.plan); plan.waves[0]!.name = 'Competing edit';
    const results = await Promise.allSettled([
      app.saveTaskPublicationDraft('owner', projectId, { proposalId, expectedRevision: 1, plan }),
      app.submitTaskPublicationDraft('owner', projectId, { proposalId, expectedDraftRevision: 1 }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const saved = await app.getTaskPublicationDraft('waves', proposalId, 'owner');
    const view = await app.getScopedProposalView('waves', proposalId, 'owner');
    if (view.publicationId) {
      const publication = await app.getTaskPublication('waves', view.publicationId, 'owner');
      expect(saved?.revision).toBe(1);
      expect(publication.request.snapshot.schemaVersion === 3 && publication.request.snapshot.waves[0]!.name).toBe('Foundation');
    } else {
      expect(saved?.revision).toBe(2);
      expect(saved?.plan.waves[0]!.name).toBe('Competing edit');
    }
  });

  it('upgrades unnamed new submissions to V3 while retaining an explicitly unassigned wave', async () => {
    const submitted = await app.submitTaskPublication('owner', projectId, { proposalId, optionKey: 'yes', taskIds: [tasks[0]!] });
    expect(submitted.request.snapshot.schemaVersion).toBe(3);
    expect(submitted.request.snapshot).toHaveProperty('waves', []);
    expect(submitted.request.snapshot.tasks[0]).toHaveProperty('waveId', null);
    expect((await app.getScopedTaskView('waves', tasks[0]!, 'owner')).task.publication?.wave).toBeNull();
    expect((await app.getTaskWorkBrief('waves', tasks[0]!, 'owner')).markdown).not.toContain('## Wave');
  });
});

const v1: TaskPublicationSnapshotV1 = { schemaVersion: 1, projectId: 'project', approval: { proposalId: 'poll', proposalRevision: 1, optionKey: 'yes', title: 'Plan', body: 'Saved option' }, tasks: ['one','two','three'].map((taskId) => ({ taskId, revisionId: `rev-${taskId}`, revision: 1, fields, modelRequirement: null, dependsOnTaskIds: [] })) };
describe('ordinary named-wave snapshot compatibility', () => {
  it('preserves the baseline version1 canonical digest and exact shape', async () => {
    const request = await createTaskPublicationReviewRequest('request', v1);
    expect(request.snapshot).toEqual(v1);
    expect(request.snapshotHash).toBe('89579d752672a7448c3219c5461a321e056e70759182115f397af8b99a5c752a');
  });
  it('binds wave labels, identity, order and assignments and rejects malformed version2 input', async () => {
    const snapshot: TaskPublicationSnapshotV2 = { ...structuredClone(v1), schemaVersion: 2, waves: [{ id: 'foundation', name: 'Foundation' }, { id: 'launch', name: 'Launch' }], tasks: v1.tasks.map((task, index) => ({ ...structuredClone(task), waveId: ['foundation','launch',null][index]! })) };
    const hash = await hashTaskPublicationSnapshot(snapshot);
    const rename = structuredClone(snapshot); rename.waves[0]!.name = 'Basics';
    expect(await hashTaskPublicationSnapshot(rename)).not.toBe(hash);
    const reorder = structuredClone(snapshot); reorder.waves.reverse(); reorder.tasks = [reorder.tasks[1]!, reorder.tasks[0]!, reorder.tasks[2]!];
    expect(await hashTaskPublicationSnapshot(reorder)).not.toBe(hash);
    const assign = structuredClone(snapshot); assign.tasks[0]!.waveId = 'launch'; assign.tasks[1]!.waveId = 'foundation'; assign.tasks = [assign.tasks[1]!, assign.tasks[0]!, assign.tasks[2]!];
    expect(await hashTaskPublicationSnapshot(assign)).not.toBe(hash);
    const unknown = structuredClone(snapshot); unknown.tasks[0]!.waveId = 'missing';
    await expect(hashTaskPublicationSnapshot(unknown)).rejects.toThrow('Invalid task publication snapshot');
    const duplicate = structuredClone(snapshot); duplicate.waves[1]!.id = 'foundation';
    await expect(hashTaskPublicationSnapshot(duplicate)).rejects.toThrow('Invalid task publication snapshot');
    await expect(hashTaskPublicationSnapshot({ ...v1, waves: [] } as unknown as TaskPublicationSnapshotV1)).rejects.toThrow('Invalid task publication snapshot');
  });
});
