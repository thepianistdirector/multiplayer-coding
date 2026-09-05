import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError, type TaskRevisionFields } from '@multiplayer/domain';
import { updateTaskAction } from '../app/p/[projectSlug]/tasks/[taskId]/edit/actions';
import { guardFormAction } from '../lib/conversation-form';
import { initialTaskEditValues, readTaskEditValues, taskEditUncertain, validateTaskEditValues } from '../lib/task-edit-form';

const mocks = vi.hoisted(() => ({ getScopedTask: vi.fn(), updateTask: vi.fn(), persist: vi.fn(), revalidate: vi.fn() }));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'owner' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks, saveApp: async () => mocks.persist() }));
vi.mock('next/cache', () => ({ revalidatePath: (value: string) => mocks.revalidate(value) }));
vi.mock('next/navigation', () => ({ redirect: (value: string) => { throw Object.assign(new Error(value), { digest: 'NEXT_REDIRECT' }); } }));
const fields: TaskRevisionFields = {
  title: 'Original title', goal: 'Original goal', body: 'Original body',
  acceptanceCriteria: ['First criterion\n\n- detail one\n- detail two', 'Second criterion'],
  repositoryId: 'saved-repository', baseSha: 'saved-base', allowedPaths: ['src/original/**'],
  prohibitedPaths: ['generated/**'], requiredCommands: ['pnpm existing-test\n  --existing-option'],
  networkPolicy: 'restricted', secretScope: [], maxExecutionPermissions: ['workspace-write'], expectedArtifactType: 'pull_request',
};
function form() {
  const data = new FormData();
  data.set('slug', 'project'); data.set('taskId', 'task'); data.set('expectedRevision', '3');
  data.set('title', ' Edited title '); data.set('goal', ' Keep goal whitespace\n'); data.set('body', 'New body\n\nNon-goals stay in ordinary prose.');
  data.append('acceptanceCriteria', 'Second criterion'); data.append('acceptanceCriteria', fields.acceptanceCriteria[0]!);
  return data;
}
const idle = { status: 'idle' } as const;
describe('ordinary task revision form', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.getScopedTask.mockResolvedValue({ project: { slug: 'project' }, task: { id: 'task', fields } });
    mocks.updateTask.mockResolvedValue({ id: 'task', revision: 4 });
  });
  it('keeps ordered multiline criteria intact in initial values and submitted fields', () => {
    const initial = initialTaskEditValues(3, fields);
    expect(initial.acceptanceCriteria).toEqual(fields.acceptanceCriteria);
    expect(initial.acceptanceCriteria).not.toBe(fields.acceptanceCriteria);
    const values = readTaskEditValues(form());
    const validation = validateTaskEditValues(values);
    expect(validation.ok).toBe(true);
    if (!validation.ok) throw new Error('Invalid ordinary fixture');
    expect(validation.expectedRevision).toBe(3);
    expect(validation.fields.acceptanceCriteria).toEqual(['Second criterion', fields.acceptanceCriteria[0]]);
    expect(validation.fields.goal).toBe(' Keep goal whitespace\n');
  });
  it('forwards only ordinary edits and the original revision, preserving all technical fields', async () => {
    await expect(updateTaskAction(idle, form())).rejects.toThrow('/p/project/tasks/task');
    expect(mocks.updateTask).toHaveBeenCalledWith('owner', 'task', {
      ...fields, title: 'Edited title', goal: ' Keep goal whitespace\n', body: 'New body\n\nNon-goals stay in ordinary prose.', acceptanceCriteria: ['Second criterion', fields.acceptanceCriteria[0]],
    }, 3);
    expect(mocks.persist).toHaveBeenCalledOnce();
    expect(mocks.revalidate).toHaveBeenCalledWith('/projects/project/tasks/task');
    expect(mocks.persist.mock.invocationCallOrder[0]).toBeLessThan(mocks.revalidate.mock.invocationCallOrder[0]!);
  });
  it('retains the exact draft on invalid criteria without writing', async () => {
    const data = form(); data.append('acceptanceCriteria', '   ');
    const state = await updateTaskAction(idle, data);
    expect(state.status).toBe('invalid');
    if (state.status === 'idle') throw new Error('Expected errors');
    expect(state.values).toEqual(readTaskEditValues(data));
    expect(mocks.updateTask).not.toHaveBeenCalled();
  });
  it('retains stale entries and does not persist or revalidate a rejected update', async () => {
    mocks.updateTask.mockRejectedValue(new DomainError('CONFLICT', 'Stale revision'));
    const state = await updateTaskAction(idle, form());
    expect(state).toMatchObject({ status: 'rejected', values: readTaskEditValues(form()) });
    expect(mocks.persist).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it('keeps entries when persistence or transport fails and never reports a confirmed save', async () => {
    mocks.persist.mockRejectedValue(new Error('Disk unavailable'));
    const guarded = guardFormAction(updateTaskAction, (_error, data) => taskEditUncertain(data));
    expect(await guarded(idle, form())).toMatchObject({ status: 'uncertain', values: readTaskEditValues(form()) });
    expect(mocks.revalidate).not.toHaveBeenCalled();
    const offline = guardFormAction(async () => { throw new Error('Offline'); }, (_error, data) => taskEditUncertain(data));
    expect(await offline(idle, form())).toMatchObject({ status: 'uncertain', values: readTaskEditValues(form()) });
  });
  it('requires an original positive saved revision', async () => {
    const data = form(); data.set('expectedRevision', '');
    expect((await updateTaskAction(idle, data)).status).toBe('invalid');
    expect(mocks.updateTask).not.toHaveBeenCalled();
  });
});
