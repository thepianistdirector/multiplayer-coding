import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import {
  getTaskPlanAction,
  saveTaskPlanAction,
  submitTaskPlanAction,
} from '../app/p/[projectSlug]/tasks/wave-actions';
const fake = vi.hoisted(() => ({
  app: {
    getProjectBySlug: vi.fn(),
    getTaskPublicationDraft: vi.fn(),
    getScopedProposalView: vi.fn(),
    getTaskPublication: vi.fn(),
    saveTaskPublicationDraft: vi.fn(),
    submitTaskPublicationDraft: vi.fn(),
  },
  persist: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'owner' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => fake.app, saveApp: fake.persist }));
vi.mock('next/cache', () => ({ revalidatePath: fake.refresh }));
const draft = {
  projectId: 'project',
  proposalId: 'poll',
  revision: 4,
  plan: {
    optionKey: 'build',
    waves: [{ id: 'wave-1', name: 'Foundation', taskIds: ['task-1'] }],
    unassignedTaskIds: [],
    dependencies: [],
  },
  updatedBy: 'owner',
  updatedAt: 1,
};
const publication = {
  id: 'pub',
  projectId: 'project',
  proposalId: 'poll',
  request: { snapshot: { tasks: [{ taskId: 'task-1' }] } },
};
describe('named wave server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fake.app.getProjectBySlug.mockResolvedValue({ id: 'project' });
    fake.app.getTaskPublicationDraft.mockResolvedValue(draft);
    fake.app.getScopedProposalView.mockResolvedValue({
      proposal: { status: 'DISCUSSION' },
      publicationId: null,
    });
    fake.app.saveTaskPublicationDraft.mockResolvedValue(draft);
    fake.app.submitTaskPublicationDraft.mockResolvedValue(publication);
    fake.persist.mockResolvedValue(undefined);
  });
  it('reads the poll status before the draft, so a draft saved before voting opened is never missed', async () => {
    await expect(getTaskPlanAction('project', 'poll')).resolves.toMatchObject({ ok: true });
    expect(fake.app.getScopedProposalView.mock.invocationCallOrder[0]).toBeLessThan(
      fake.app.getTaskPublicationDraft.mock.invocationCallOrder[0]!,
    );
  });
  it('persists the expected draft revision before returning confirmation and revalidating', async () => {
    const input = { proposalId: 'poll', expectedRevision: 3, plan: draft.plan };
    await expect(saveTaskPlanAction('project', input)).resolves.toEqual({ ok: true, value: draft });
    expect(fake.app.saveTaskPublicationDraft).toHaveBeenCalledWith('owner', 'project', input);
    expect(fake.persist.mock.invocationCallOrder[0]).toBeLessThan(
      fake.refresh.mock.invocationCallOrder[0]!,
    );
  });
  it('sends only the saved revision to submission and persists before refreshing task/poll surfaces', async () => {
    const input = { proposalId: 'poll', expectedDraftRevision: 4 };
    await expect(submitTaskPlanAction('project', input)).resolves.toEqual({
      ok: true,
      value: publication,
    });
    expect(fake.app.submitTaskPublicationDraft).toHaveBeenCalledWith('owner', 'project', input);
    expect(fake.app.saveTaskPublicationDraft).not.toHaveBeenCalled();
    expect(fake.persist.mock.invocationCallOrder[0]).toBeLessThan(
      fake.refresh.mock.invocationCallOrder[0]!,
    );
    expect(fake.refresh).toHaveBeenCalledWith('/p/project/proposals/poll/tasks');
  });
  it('returns conflict and failed persistence without success or revalidation', async () => {
    fake.app.saveTaskPublicationDraft.mockRejectedValueOnce(
      new DomainError('CONFLICT', 'The saved roadmap draft changed.'),
    );
    await expect(
      saveTaskPlanAction('project', { proposalId: 'poll', expectedRevision: 3, plan: draft.plan }),
    ).resolves.toEqual({ ok: false, error: 'The saved roadmap draft changed.' });
    expect(fake.persist).not.toHaveBeenCalled();
    expect(fake.refresh).not.toHaveBeenCalled();
    fake.persist.mockRejectedValueOnce(new Error('local persistence fixture failure'));
    expect(
      (
        await saveTaskPlanAction('project', {
          proposalId: 'poll',
          expectedRevision: 3,
          plan: draft.plan,
        })
      ).ok,
    ).toBe(false);
    expect(fake.refresh).not.toHaveBeenCalled();
  });
  it('reloads saved draft and current publication marker without starting any mutation', async () => {
    fake.app.getScopedProposalView.mockResolvedValue({
      proposal: { status: 'DISCUSSION' },
      publicationId: 'pub',
    });
    fake.app.getTaskPublication.mockResolvedValue(publication);
    await expect(getTaskPlanAction('project', 'poll')).resolves.toEqual({
      ok: true,
      value: { draft, publication, pollStatus: 'DISCUSSION' },
    });
    expect(fake.app.getTaskPublicationDraft).toHaveBeenCalledWith('project', 'poll', 'owner');
    expect(fake.app.getTaskPublication).toHaveBeenCalledWith('project', 'pub', 'owner');
    expect(fake.persist).not.toHaveBeenCalled();
    expect(fake.app.submitTaskPublicationDraft).not.toHaveBeenCalled();
  });
});
