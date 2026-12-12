import { createHistoryApp, type PlanHistoryFixture } from './helpers/history/app.js';
import { prepareTaskPlanningFixture } from './helpers/task-planning-fixture.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { TaskRevisionFields } from '@multiplayer/domain';
import { type TaskPublicationReviewAdapter } from './helpers/history/review.js';
import type { SaveTaskPublicationDraftInput } from './helpers/history/history-types.js';
import { testQuery } from './helpers/test-app.js';

const fields: TaskRevisionFields = { title: 'Wave task', goal: 'Explain the agreed work', body: 'Saved instructions', acceptanceCriteria: ['Copy is clear'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };
// Synthetic transcript exercises lifecycle only; no actual model is called.
const reviewer: TaskPublicationReviewAdapter = { mode: 'responses', async review(request) {
  return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1, summary: 'Synthetic', limitations: ['Fixture only'], findings: [], evidence: { kind: 'provider', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
} };

describe('live quest plan and immutable publication', () => {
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
    await testQuery('UPDATE quest_plan_release SET enabled=true');
    input = { proposalId, expectedRevision: null, plan: { optionKey: 'yes', waves: [{ name: '  Foundation  ', taskIds: [tasks[0]!] }, { name: 'Launch', taskIds: [tasks[1]!] }], unassignedTaskIds: [tasks[2]!], dependencies: [{ taskId: tasks[1]!, dependsOnTaskIds: [tasks[0]!] }] } };
  });

  afterEach(async () => { await testQuery('UPDATE quest_plan_release SET enabled=false'); });
  async function publish() {
    const draft = await app.saveTaskPublicationDraft('owner', projectId, input);
    const plan = await app.submitTaskPublicationDraft('owner', projectId, { proposalId, expectedDraftRevision: draft.revision });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    await app.reviewTaskPublication('owner', plan.id);
    await app.openVote('owner', proposalId);
    await app.decideProposal('owner', proposalId, true, 'yes');
    return plan;
  }
  async function read() {
    const page = await app.getQuestPlan('owner', 'waves', {});
    if (!('quests' in page)) throw Error('Expected quest plan page');
    return page;
  }
  async function save(edits: Record<string, unknown>) {
    const expectedVersion = (await read()).version;
    const preview = await app.getQuestPlan('owner', 'waves', { expectedVersion, edits });
    if (!('digest' in preview)) throw Error('Expected preview');
    return app.updateQuestPlan('owner', 'waves', { expectedVersion, edits, previewDigest: preview.digest });
  }

  it('changes current placement across sources while keeping reviewed IDs, requirements and frozen membership', async () => {
    const published = await publish();
    const [a, b, c] = tasks as [string, string, string];
    const extra = await app.createTask('owner', projectId, { ...fields, title: 'Extra' }, { publish: true });
    const old = await app.getScopedTask('waves', b, null);
    const original = await app.getTaskPublication('waves', published.id, null);
    const plan = await read();
    const launch = plan.waves[1]!;
    const first = plan.waves[0]!;
    expect(first.name).toBe('Foundation');
    expect(launch.key).not.toBe(first.key);
    expect(plan.quests.find((row) => row.questId === b)).toMatchObject({ dependsOnQuestIds: [a], waveKey: launch.key });
    await save({
      waves: [{ action: 'edit', key: first.key, name: 'Orbit', startsOn: '2027-01-01' }],
      waveOrder: [launch.key, first.key],
      quests: [
        { questId: b, waveKey: first.key, dependsOnQuestIds: [] },
        { questId: c, waveKey: null, dependsOnQuestIds: [b] },
        { questId: extra.id, waveKey: first.key, dependsOnQuestIds: [a, c] },
      ],
    });
    const now = await app.getScopedTask('waves', b, null);
    expect(now.task).toEqual(old.task);
    expect(old.available).toBe(false);
    expect(now.available).toBe(true);
    const overview = await app.listPublicProjectOverview('waves', null);
    const all = await app.listProjectTaskPage('waves', null, {});
    for (const rows of [all.tasks, overview.tasks, (await app.listProjectTasks('waves', null)).tasks]) {
      expect(rows.find((row) => row.id === b)?.publication).toMatchObject({
        publicationId: published.id, snapshotHash: original.request.snapshotHash,
        wave: { id: first.id, name: 'Orbit', position: 2 }, dependsOnTaskIds: [], reviewedDependsOnTaskIds: [a],
      });
      expect(rows.find((row) => row.id === extra.id)?.publication).toMatchObject({
        publicationId: null, snapshotHash: null, wave: { name: 'Orbit', position: 2 }, dependsOnTaskIds: [a, c],
      });
    }
    expect(overview.availableTaskIds.sort()).toEqual([a, b].sort());
    expect(all.totals.available).toBe(2);
    const board = (available: boolean) => app.searchPublicQuests({ q: '', limit: 10, offset: 0, available });
    expect((await board(true)).quests.map(row => row.task.id).sort()).toEqual([a, b].sort());
    expect((await board(false)).quests.filter(row => row.task.available).map(row => row.task.id).sort()).toEqual([a, b].sort());
    const [card] = await app.listPublicProjectCards([projectId]);
    expect(card?.available).toBe(2);
    expect(card?.progress).toEqual(await app.getProjectProgress('waves', null));
    expect(card?.progress.waves).toEqual({ total: 1, done: 0 });
    expect((await app.getScopedTaskView('waves', a, null)).task.publication?.wave).toMatchObject({
      id: first.id, name: 'Orbit', position: 2, startsOn: '2027-01-01',
    });
    const brief = (await app.getTaskWorkBrief('waves', b, null)).markdown;
    expect(brief).toContain('2. Orbit');
    expect(brief).not.toContain('## Prerequisites');
    expect(await app.getTaskPublication('waves', published.id, null)).toEqual(original);
    const history = await app.getPublishedTaskPlanTaskPage('waves', published.id, null);
    expect(history.plan.waves.map((row) => row.name)).toEqual(['Foundation', 'Launch']);
    expect(history.tasks.map((row) => row.task)).toEqual(original.request.snapshot.tasks);
    await expect(save({ quests: [{ questId: b, dependsOnQuestIds: [extra.id] }] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.claimTask('owner', c)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await app.claimTask('owner', b)).status).toBe('CLAIMED');
    expect((await read()).quests.find((t) => t.questId === b)?.editable).toBe(false);
  });

  it('keeps an inherited edge blocking after the referenced entry disappears, even for an owner', async () => {
    await publish();
    const a = tasks[0]!, b = tasks[1]!;
    await testQuery("UPDATE tasks SET status='DONE' WHERE id=$1", [a]);
    expect((await app.getScopedTask('waves', b, null)).available).toBe(true);
    await testQuery('DELETE FROM task_publication_entries WHERE task_id=$1', [a]);
    for (const viewer of ['owner', null]) expect((await app.getScopedTask('waves', b, viewer)).available).toBe(false);
    await expect(app.claimTask('owner', b)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await app.listPublicProjectCards([projectId]))[0]!.available).toBe(1);
    const result = await app.searchPublicQuests({ q: '', limit: 10, offset: 0, available: true });
    expect(result.total).toBe(1);
    expect(result.quests.map(row => row.task.id)).not.toContain(b);
  });

  it('retains a cleared edge after closure and permits later unrelated edits', async () => {
    const published = await publish();
    const [a, b] = tasks as [string, string, string];
    const wave = (await read()).waves[0]!;
    await save({ quests: [
      { questId: b, waveKey: wave.key, dependsOnQuestIds: [] },
      { questId: a, dependsOnQuestIds: [b] },
    ] });
    const { task } = await app.getScopedTask('waves', b, 'owner');
    if (task.status !== 'READY' && task.status !== 'BACKLOG') throw new Error('Expected an open quest');
    await app.closeQuest('owner', 'waves', { taskId: b, reason: 'Retired after review', expected: {
      revisionId: task.revisionId, revisionHash: task.revisionHash, status: task.status, modelRequirement: task.modelRequirement,
    } });
    expect((await app.claimTask('owner', a)).status).toBe('CLAIMED');
    await testQuery("UPDATE tasks SET status='DONE' WHERE id=$1", [a]);
    await expect(save({ waves: [{ action: 'add', key: 'new:later', name: 'Later work' }] })).resolves.toMatchObject({ verified: true });
    const closed = (await read()).quests.find((quest) => quest.questId === b);
    expect(closed).toMatchObject({ status: 'CANCELLED', editable: false, waveKey: wave.key, dependsOnQuestIds: [] });
    const detail = (await app.getScopedTaskView('waves', b, null)).task.publication;
    expect(detail).toMatchObject({ wave: { id: wave.id }, dependsOnTaskIds: [], reviewedDependsOnTaskIds: [a] });
    const history = await app.getTaskPublication('waves', published.id, null);
    expect(history.request).toEqual(published.request);
  });
});
