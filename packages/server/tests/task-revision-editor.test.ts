import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { createTestApp, type TestApp } from './helpers/test-app.js';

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
    const project = await app.createProject('usr_owner', { name: 'Task editing', slug: 'task-editing', tagline: 'Edit saved work', descriptionMarkdown: 'Task editing fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    taskId = (await app.createTask('usr_owner', project.id, fields)).id;
  });
  it('updates the saved revision and downloaded brief while retaining claim and model metadata', async () => {
    await app.setTaskModelRequirement('usr_owner', taskId, { allowed: [{ provider: 'openai', model: 'gpt-6-astra', minEffort: 'high' }], note: 'Saved instruction' });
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
