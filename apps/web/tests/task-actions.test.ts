import { DomainError } from '@multiplayer/domain';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  releaseAction,
  modelRequirementAction,
} from '../app/projects/[projectSlug]/quests/[taskId]/actions';
import { guardFormAction } from '../lib/conversation-form';
import type { TaskActionState } from '../lib/task-form';
const state = vi.hoisted(() => ({
  releaseTaskClaim: vi.fn(),
  getScopedTask: vi.fn(),
  setTaskModelRequirement: vi.fn(),
  save: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'user' }) }));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => state,
  saveApp: async () => state.save(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw Object.assign(new Error(path), { digest: 'NEXT_REDIRECT' });
  },
}));
const idle = { status: 'idle' } as const;
function form(values: Record<string, string>) {
  const data = new FormData();
  Object.entries({ slug: 'project', taskId: 'task', ...values }).forEach(([key, value]) =>
    data.set(key, value),
  );
  return data;
}
describe('ordinary task form actions', () => {
  beforeEach(() => {
    Object.values(state).forEach((mock) => mock.mockReset());
    state.getScopedTask.mockResolvedValue({ task: { modelRequirement: null } });
  });
  it('rejects a missing model inline without discarding submitted values or writing', async () => {
    const data = form({
      intent: 'add',
      provider: '  openai ',
      model: '',
      modelNote: 'my draft',
      minEffort: 'high',
    });
    expect(await modelRequirementAction(idle, data)).toEqual({
      status: 'error',
      message: 'Enter both a provider and a model.',
    });
    expect(data.get('provider')).toBe('  openai ');
    expect(data.get('modelNote')).toBe('my draft');
    expect(state.setTaskModelRequirement).not.toHaveBeenCalled();
  });
  it('removes the named model while preserving the current saved note and expected value', async () => {
    const current = {
      allowed: [
        { provider: 'openai', model: 'astra', minEffort: 'high' },
        { provider: 'anthropic', model: 'fable', minEffort: 'medium' },
      ],
      note: 'new note',
    };
    state.getScopedTask.mockResolvedValue({ task: { modelRequirement: current } });
    await expect(
      modelRequirementAction(idle, form({ remove: '["openai","astra"]', modelNote: 'stale note' })),
    ).rejects.toThrow('notice=model-saved');
    expect(state.setTaskModelRequirement).toHaveBeenCalledWith(
      'user',
      'task',
      { allowed: [current.allowed[1]], note: 'new note' },
      current,
    );
  });
  it('preserves a newer saved note when adding a model with an untouched stale note field', async () => {
    const current = {
      allowed: [{ provider: 'openai', model: 'astra', minEffort: 'high' }],
      note: 'newer note',
    };
    state.getScopedTask.mockResolvedValue({ task: { modelRequirement: current } });
    await expect(
      modelRequirementAction(
        idle,
        form({
          intent: 'add',
          provider: 'anthropic',
          model: 'fable',
          originalModelNote: 'older note',
          modelNote: 'older note',
        }),
      ),
    ).rejects.toThrow('notice=model-saved');
    expect(state.setTaskModelRequirement.mock.calls[0]?.[2].note).toBe('newer note');
  });
  it('rejects a stale replacement note while retaining the submitted draft and the newer saved note', async () => {
    const current = { allowed: [{ provider: 'openai', model: 'astra', minEffort: 'high' }], note: 'Saved by tab A' };
    state.getScopedTask.mockResolvedValue({ task: { modelRequirement: current } });
    const data = form({ intent: 'save', originalModelNote: 'Original note', modelNote: 'Unsaved tab B note' });
    expect(await modelRequirementAction(idle, data)).toMatchObject({ status: 'error', message: expect.stringContaining('changed') });
    expect(data.get('modelNote')).toBe('Unsaved tab B note');
    expect(state.setTaskModelRequirement).not.toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
    expect(current.note).toBe('Saved by tab A');
  });
  it('saves a fresh replacement note with the current requirement as the atomic expected value', async () => {
    const current = { allowed: [{ provider: 'openai', model: 'astra', minEffort: 'high' }], note: 'Original note' };
    state.getScopedTask.mockResolvedValue({ task: { modelRequirement: current } });
    await expect(modelRequirementAction(idle, form({ intent: 'save', originalModelNote: 'Original note', modelNote: 'Fresh replacement' }))).rejects.toThrow('notice=model-saved');
    expect(state.setTaskModelRequirement).toHaveBeenCalledWith('user', 'task', { ...current, note: 'Fresh replacement' }, current);
    expect(state.save).toHaveBeenCalledOnce();
  });
  it('reports a concurrent edit inline without a false success', async () => {
    state.setTaskModelRequirement.mockRejectedValue(new DomainError('CONFLICT', 'Changed'));
    expect(
      (
        await modelRequirementAction(
          idle,
          form({ intent: 'add', provider: 'openai', model: 'astra', originalModelNote: '' }),
        )
      ).status,
    ).toBe('error');
    expect(state.setTaskModelRequirement).toHaveBeenCalledOnce();
    expect(state.save).not.toHaveBeenCalled();
  });
  const releaseFields = { claimVersion: 'a'.repeat(64) };
  it('refuses an old release form with no claim version before calling the writer', async () => {
    expect(await releaseAction(idle, form({}))).toMatchObject({ status: 'error', message: expect.stringContaining('changed') });
    expect(state.releaseTaskClaim).not.toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
  });
  it('releases only after the authoritative action and save succeed, and returns to the quest page', async () => {
    await expect(releaseAction(idle, form(releaseFields))).rejects.toThrow('/projects/project/quests/task?notice=released');
    expect(state.releaseTaskClaim).toHaveBeenCalledWith('user', 'task', { projectSlug: 'project', version: releaseFields.claimVersion });
    expect(state.save).toHaveBeenCalledTimes(1);
  });
  it('returns an ordinary stale release error inline', async () => {
    state.releaseTaskClaim.mockRejectedValue(new DomainError('INVALID_STATE', 'Changed'));
    expect((await releaseAction(idle, form(releaseFields))).status).toBe('error');
    expect(state.save).not.toHaveBeenCalled();
  });
  it('lets the existing transport guard recover unexpected failure without asserting no write', async () => {
    state.save.mockRejectedValue(new Error('connection lost'));
    const data = form({ ...releaseFields, note: 'keep me' });
    const guarded = guardFormAction<TaskActionState>(releaseAction, () => ({
      status: 'error',
      message: 'Not confirmed',
    }));
    expect(await guarded(idle, data)).toEqual({ status: 'error', message: 'Not confirmed' });
    expect(data.get('note')).toBe('keep me');
  });
});
