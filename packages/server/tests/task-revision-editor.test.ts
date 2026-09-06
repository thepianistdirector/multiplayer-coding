import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = {
  title: 'Original task', goal: 'Original goal', body: 'Original instructions',
  acceptanceCriteria: ['First result\nwith a second line', 'Second result'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: ['generated/**'],
  requiredCommands: ['pnpm test', 'pnpm typecheck'], networkPolicy: 'none', secretScope: [],
  maxExecutionPermissions: ['workspace-write'], expectedArtifactType: 'pull_request',
};
describe('ordinary task revision editor', () => {
  let app: TestApp;
  let taskId: string;
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'usr_owner', email: 'owner@task-edit.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    const project = await app.createSeedProject('usr_owner', { name: 'Task editing', slug: 'task-editing', tagline: 'Edit saved work', descriptionMarkdown: 'Task editing fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    taskId = (await app.createTask('usr_owner', project.id, fields)).id;
  });
  it('updates the saved revision and downloaded brief while retaining claim and model metadata', async () => {
    await app.setTaskModelRequirement('usr_owner', taskId, { allowed: [{ provider: 'openai', model: 'gpt-6-astra', minEffort: 'high' }], note: 'Saved instruction' });
    // Explicitly represent a pre-publication legacy task; new drafts must remain unclaimable.
    if (app instanceof MultiplayerApp) app.db.taskPublicationEntries.find((entry) => entry.taskId === taskId)!.state = 'LEGACY_UNREVIEWED';
    else await ownerTestPool()!.query("UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1", [taskId]);
    await app.claimTask('usr_owner', taskId, 'Existing work');
    const before = await app.getScopedTask('task-editing', taskId, 'usr_owner');
    const claim = structuredClone(before.task.claim);
    const requirement = structuredClone(before.task.modelRequirement);
    const edited = { ...fields, title: 'Edited task title', goal: 'Edited goal', body: 'Edited instructions\n\nNon-goals: no new providers.', acceptanceCriteria: ['Second result', 'First result\nwith a second line'] };
    const saved = await app.updateTask('usr_owner', taskId, edited, 1);
    expect(saved.revision).toBe(2);
    const read = (await app.getScopedTask('task-editing', taskId, null)).task;
    expect(read.fields).toEqual(edited);
    expect(read.title).toBe(edited.title);
    expect(read.status).toBe('CLAIMED');
    expect(read.claim).toEqual(claim);
    expect(read.modelRequirement).toEqual(requirement);
    const brief = await app.getTaskWorkBrief('task-editing', taskId, null);
    expect(brief.markdown).toContain(edited.title);
    expect(brief.markdown).toContain(edited.goal);
    expect(brief.markdown).toContain(edited.body);
    expect(brief.markdown).toContain('### Saved revision\n\n```text\n2\n```');
    expect(brief.markdown.indexOf('Second result')).toBeLessThan(brief.markdown.indexOf('First result'));
  });
  it('corrects draft scope in saved readback, brief and the subsequently frozen snapshot', async () => {
    const before = (await app.getScopedTask('task-editing', taskId, 'usr_owner')).task;
    const corrected = { ...before.fields, allowedPaths: ['src/correct/**'], prohibitedPaths: ['src/keep/**'], requiredCommands: ['pnpm corrected-test\n  --fixture'] };
    await app.updateTask('usr_owner', taskId, corrected, 1);
    expect((await app.getScopedTask('task-editing', taskId, 'usr_owner')).task.fields).toEqual(corrected);
    const brief = await app.getTaskWorkBrief('task-editing', taskId, 'usr_owner');
    for (const value of [...corrected.allowedPaths, ...corrected.prohibitedPaths, ...corrected.requiredCommands]) expect(brief.markdown).toContain(value);
    await expect(app.claimTask('usr_owner', taskId)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    const poll = await app.createProposal('usr_owner', before.projectId, 'Confirm corrected draft', 'Ordinary fixture');
    const publication = await app.submitTaskPublication('usr_owner', before.projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: [taskId] });
    expect(publication.request.snapshot.tasks[0]?.fields).toEqual(corrected);
    expect(publication.review.status).toBe('PENDING');
    await expect(app.updateTask('usr_owner', taskId, fields, 2)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await app.getTaskPublication('task-editing', publication.id, 'usr_owner')).request).toEqual(publication.request);
  });
  it('rejects a stale save without changing the newer task', async () => {
    await app.updateTask('usr_owner', taskId, { ...fields, title: 'Saved by another editor' }, 1);
    const before = structuredClone((await app.getScopedTask('task-editing', taskId, 'usr_owner')).task);
    await expect(app.updateTask('usr_owner', taskId, { ...fields, title: 'Stale draft' }, 1)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await app.getScopedTask('task-editing', taskId, 'usr_owner')).task).toEqual(before);
  });
  it('allows only one of two concurrent saves from the same revision', async () => {
    const outcomes = await Promise.allSettled([
      app.updateTask('usr_owner', taskId, { ...fields, title: 'First concurrent editor' }, 1),
      app.updateTask('usr_owner', taskId, { ...fields, title: 'Second concurrent editor' }, 1),
    ]);
    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((item) => item.status === 'rejected')).toMatchObject([{ reason: { code: 'CONFLICT' } }]);
    expect((await app.getScopedTask('task-editing', taskId, 'usr_owner')).task.revision).toBe(2);
  });
});
