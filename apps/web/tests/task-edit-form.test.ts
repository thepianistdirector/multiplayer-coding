import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError, type TaskRevisionFields } from '@multiplayer/domain';
import { updateTaskAction } from '../app/projects/[projectSlug]/quests/[taskId]/(work)/edit/actions';
import { guardFormAction } from '../lib/conversation-form';
import { preserveTaskScopeText, initialTaskEditValues, readTaskEditValues, taskEditUncertain, validateTaskEditValues } from '../lib/task-edit-form';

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
  for (const field of ['allowedPaths', 'prohibitedPaths', 'requiredCommands'] as const) for (const value of fields[field]) data.append(field, value);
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
  it('forwards the original revision and retains untouched scope and other saved configuration', async () => {
    await expect(updateTaskAction(idle, form())).rejects.toThrow('/projects/project/quests/task');
    expect(mocks.updateTask).toHaveBeenCalledWith('owner', 'task', {
      ...fields, title: 'Edited title', goal: ' Keep goal whitespace\n', body: 'New body\n\nNon-goals stay in ordinary prose.', acceptanceCriteria: ['Second criterion', fields.acceptanceCriteria[0]],
    }, 3);
    expect(mocks.persist).toHaveBeenCalledOnce();
    expect(mocks.revalidate).toHaveBeenCalledWith('/projects/project/quests/task');
    expect(mocks.persist.mock.invocationCallOrder[0]).toBeLessThan(mocks.revalidate.mock.invocationCallOrder[0]!);
  });
  it('corrects or clears scope items without changing unrelated configuration or multiline commands', async () => {
    const data = form(); data.delete('allowedPaths'); data.append('allowedPaths', 'src/corrected/**');
    data.delete('prohibitedPaths');
    data.delete('requiredCommands'); data.append('requiredCommands', 'pnpm corrected-test\n  --keep-option');
    await expect(updateTaskAction(idle, data)).rejects.toThrow('/projects/project/quests/task');
    expect(mocks.updateTask.mock.calls[0]?.[2]).toMatchObject({
      allowedPaths: ['src/corrected/**'], prohibitedPaths: [], requiredCommands: ['pnpm corrected-test\n  --keep-option'],
      repositoryId: fields.repositoryId, baseSha: fields.baseSha, networkPolicy: fields.networkPolicy,
      secretScope: fields.secretScope, maxExecutionPermissions: fields.maxExecutionPermissions, expectedArtifactType: fields.expectedArtifactType,
    });
    const initial = initialTaskEditValues(3, fields);
    expect(initial.requiredCommands).toEqual(fields.requiredCommands);
    expect(initial.requiredCommands).not.toBe(fields.requiredCommands);
  });
  it('keeps unchanged saved multiline command bytes when the browser normalizes line endings', async () => {
    const data = form(); data.delete('requiredCommands');
    data.append('requiredCommands', fields.requiredCommands[0]!.replace(/\n/g, '\r\n'));
    data.append('requiredCommands', 'pnpm newly-added');
    await expect(updateTaskAction(idle, data)).rejects.toThrow('/projects/project/quests/task');
    expect(mocks.updateTask.mock.calls[0]?.[2].requiredCommands).toEqual([...fields.requiredCommands, 'pnpm newly-added']);
  });
  it('preserves each unchanged duplicate command with its own saved newline bytes', () => {
    const saved = { ...fields, requiredCommands: ['echo first\necho next', 'echo first\r\necho next'] };
    const submitted = { ...fields, requiredCommands: ['echo first\r\necho next', 'echo first\r\necho next'] };
    expect(preserveTaskScopeText(saved, submitted).requiredCommands).toEqual(saved.requiredCommands);
  });
  it('consumes each saved match once when scope items are reordered or removed', () => {
    const saved = { ...fields, requiredCommands: ['echo first\necho next', 'pnpm removed', 'echo first\r\necho next'] };
    const removed = { ...fields, requiredCommands: ['echo first\r\necho next', 'echo first\r\necho next'] };
    expect(preserveTaskScopeText(saved, removed).requiredCommands).toEqual([saved.requiredCommands[0], saved.requiredCommands[2]]);
    const reordered = { ...fields, requiredCommands: ['pnpm removed', 'echo first\r\necho next', 'echo first\r\necho next', 'pnpm added'] };
    expect(preserveTaskScopeText(saved, reordered).requiredCommands).toEqual(['pnpm removed', saved.requiredCommands[0], saved.requiredCommands[2], 'pnpm added']);
  });
  it('saves a title edit when the form resubmits a saved base commit that is not a full SHA', async () => {
    const data = form(); data.set('baseSha', 'saved-base');
    await expect(updateTaskAction(idle, data)).rejects.toThrow('/projects/project/quests/task');
    expect(mocks.updateTask.mock.calls[0]![2]).toMatchObject({ title: 'Edited title', baseSha: 'saved-base' });
  });
  it('keeps a saved base commit with surrounding spaces exactly when a title edit resubmits it', async () => {
    mocks.getScopedTask.mockResolvedValue({ project: { slug: 'project' }, task: { id: 'task', fields: { ...fields, baseSha: 'main-sha ' } } });
    const data = form(); data.set('baseSha', 'main-sha ');
    await expect(updateTaskAction(idle, data)).rejects.toThrow('/projects/project/quests/task');
    expect(mocks.updateTask.mock.calls[0]![2]).toMatchObject({ title: 'Edited title', baseSha: 'main-sha ' });
  });
  it('rejects oversized scope text while retaining all entered items', async () => {
    const data = form(); data.append('allowedPaths', 'x'.repeat(10001));
    const result = await updateTaskAction(idle, data);
    expect(result).toMatchObject({ status: 'invalid', values: readTaskEditValues(data), errors: [{ field: 'allowedPaths' }] });
    expect(mocks.updateTask).not.toHaveBeenCalled();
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
