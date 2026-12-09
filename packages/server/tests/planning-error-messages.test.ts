import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import type { Project, Proposal, Task } from '../src/models.js';
import type { SaveTaskPublicationDraftInput } from '../src/task-publication-types.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = { title: 'Planning error task', goal: 'Explain', body: 'Write it.', acceptanceCriteria: ['Done'], repositoryId: null, baseSha: null, allowedPaths: ['docs/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'draft_pull_request' };
type DraftPlan = SaveTaskPublicationDraftInput['plan'];
const plan = (optionKey: string | null, taskIds: string[]): DraftPlan => ({ optionKey, waves: [{ name: 'First', taskIds }], unassignedTaskIds: [], dependencies: [] });
const hint = (code: string, argument: string, nextTool?: string) =>
  ({ code, details: expect.objectContaining(nextTool ? { argument, nextTool } : { argument }) });

describe('planning errors name the argument at fault and the tool that supplies it', () => {
  let app: TestApp, project: Project, other: Project, task: Task, poll: Proposal;
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@planning-errors.test', username: 'planning_errors_owner', displayName: 'owner', password: 'password123' });
    const input = { tagline: 'Local fixture', descriptionMarkdown: '', visibility: 'PUBLIC' as const, kind: 'OPEN_SOURCE' as const, licenseSpdx: null };
    project = await app.createSeedProject('owner', { ...input, name: 'LOCAL planning errors', slug: 'planning-errors' });
    other = await app.createSeedProject('owner', { ...input, name: 'LOCAL other', slug: 'planning-errors-other' });
    task = await app.createTask('owner', project.id, fields);
    poll = await app.createProposal('owner', project.id, 'Plan poll', 'Choose.', { options: [{ key: 'build', label: 'Build', explanation: 'The plan.', estimatedTokens: null, risks: [] }, { key: 'wait', label: 'Wait', explanation: 'Context.', estimatedTokens: null, risks: [] }] });
  });
  const save = (expectedRevision: number | null, draft = plan('build', [task.id]), proposalId = poll.id) =>
    app.saveTaskPublicationDraft('owner', project.id, { proposalId, expectedRevision, plan: draft });

  it('draft revisions name expectedRevision or expectedDraftRevision and get_draft', async () => {
    await expect(save(4)).rejects.toMatchObject({ ...hint('CONFLICT', 'expectedRevision', 'tanduna.task_plans.get_draft'), message: expect.stringContaining('not 4') });
    await expect(save(0)).rejects.toMatchObject(hint('INVALID_INPUT', 'expectedRevision', 'tanduna.task_plans.get_draft'));
    await save(null);
    await expect(app.submitTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedDraftRevision: 2 }))
      .rejects.toMatchObject(hint('CONFLICT', 'expectedDraftRevision', 'tanduna.task_plans.get_draft'));
  });

  it('plan contents name the plan field and the tool that lists valid values', async () => {
    await expect(save(null, plan('missing', [task.id]))).rejects.toMatchObject({ ...hint('INVALID_INPUT', 'plan.optionKey', 'tanduna.proposals.get'), message: 'Option missing is not on this poll' });
    const foreign = await app.createTask('owner', other.id, fields);
    await expect(save(null, plan('build', [foreign.id]))).rejects.toMatchObject(hint('NOT_FOUND', 'plan.waves[].taskIds', 'tanduna.tasks.list'));
    await expect(save(null, { ...plan('build', []), waves: [], unassignedTaskIds: [foreign.id] })).rejects.toMatchObject(hint('NOT_FOUND', 'plan.unassignedTaskIds', 'tanduna.tasks.list'));
    await expect(app.getScopedTask(project.slug, 'tsk_missing', 'owner')).rejects.toMatchObject(hint('NOT_FOUND', 'taskId'));
    await expect(save(null, { ...plan('build', [task.id]), waves: [{ id: 'wave_unknown', name: 'First', taskIds: [task.id] }] } as DraftPlan))
      .rejects.toMatchObject(hint('INVALID_INPUT', 'plan.waves[].id', 'tanduna.task_plans.get_draft'));
    await expect(save(null, { ...plan('build', [task.id]), dependencies: [{ taskId: task.id, dependsOnTaskIds: [task.id] }] }))
      .rejects.toMatchObject(hint('INVALID_INPUT', 'plan.dependencies'));
    await expect(save(null, plan('build', [task.id]), 'prp_missing')).rejects.toMatchObject(hint('NOT_FOUND', 'proposalId', 'tanduna.proposals.list'));
  });

  it('submission names the poll and the draft tool', async () => {
    await expect(app.submitTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedDraftRevision: 1 }))
      .rejects.toMatchObject({ ...hint('CONFLICT', 'expectedDraftRevision', 'tanduna.task_plans.get_draft'), message: expect.stringContaining('no draft saved yet') });
    await save(null, plan(null, [task.id]));
    await expect(app.submitTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedDraftRevision: 1 }))
      .rejects.toMatchObject(hint('INVALID_INPUT', 'expectedDraftRevision', 'tanduna.task_plans.save_draft'));
  });

  it('voting and decisions on an unreviewed plan name the poll and the next tool', async () => {
    await save(null);
    await app.submitTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedDraftRevision: 1 });
    // The proposal is right; its state is not ready. No argument is blamed; the message names the next call.
    await expect(app.openVote('owner', poll.id)).rejects.toMatchObject({ code: 'INVALID_STATE', details: {}, message: expect.stringContaining('tanduna.task_publications.review_brief') });
    await expect(app.decideProposal('owner', poll.id, true, 'build')).rejects.toMatchObject({ code: 'INVALID_STATE', details: {}, message: expect.stringContaining('tanduna.proposals.open_vote') });
    await expect(app.updateTask('owner', task.id, { ...fields, title: 'Edited' })).rejects.toMatchObject(hint('INVALID_STATE', 'taskId', 'tanduna.tasks.create'));
  });

  it('planning requirements name the requirement path and the revision tool', async () => {
    await expect(app.setTaskPlanningRequirements('owner', task.id, null, 9)).rejects.toMatchObject({ ...hint('CONFLICT', 'expectedRevision', 'tanduna.tasks.get_requirements'), message: expect.stringContaining('not 9') });
    await expect(app.setTaskPlanningRequirements('owner', task.id, { schemaVersion: 2 } as never, task.revision))
      .rejects.toMatchObject({ ...hint('INVALID_INPUT', 'requirements'), message: expect.stringMatching(/^planningRequirements: /) });
  });
});
