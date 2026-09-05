import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canConvertProposalDecision, taskDraftFromProposalDecision } from '../lib/proposal-task';
import { toTaskAction } from '../app/p/[projectSlug]/proposals/[proposalId]/task-actions';
import { decideAction } from '../app/p/[projectSlug]/proposals/[proposalId]/decision-actions';

const fake = vi.hoisted(() => ({
  app: { getScopedProposalView: vi.fn(), decideProposal: vi.fn(), createTask: vi.fn() },
  save: vi.fn(), refresh: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'owner' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => fake.app, saveApp: fake.save }));
vi.mock('next/cache', () => ({ revalidatePath: fake.refresh }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); }, notFound: () => { throw new Error('Not found'); } }));

const options = [
  { key: 'small', label: 'Small plan', explanation: 'Only the editor.' },
  { key: 'large', label: 'Large plan', explanation: 'Editor and overview.\n\n```markdown\nPreserve wording.\n```' },
];
const proposal = { id: 'poll1', title: 'Choose plan', body: 'Original proposal body.', status: 'DECIDED_APPROVED', approvedOptionKey: 'large' };

describe('ordinary recorded poll decision web', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fake.app.getScopedProposalView.mockResolvedValue({ publicationId: null });
    fake.app.decideProposal.mockResolvedValue(proposal);
    fake.save.mockResolvedValue(undefined);
  });

  it('carries only the confirmed alternative wording into an editable task draft without guessed scope', () => {
    const fields = taskDraftFromProposalDecision(proposal, options);
    expect(fields.body).toContain(proposal.body);
    expect(fields.body).toContain('large: Large plan');
    expect(fields.body).toContain(options[1]!.explanation);
    expect(fields.body).not.toContain('Only the editor.');
    expect(fields.body).toContain('The maintainer must author acceptance criteria');
    expect(fields).toMatchObject({ acceptanceCriteria: [], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null });
  });

  it('blocks unknown comparison outcomes and non-approved decisions without using a tally or advice', () => {
    expect(canConvertProposalDecision({ ...proposal, approvedOptionKey: null }, options)).toBe(false);
    expect(() => taskDraftFromProposalDecision({ ...proposal, approvedOptionKey: null }, options)).toThrow('no recorded approved alternative');
    expect(canConvertProposalDecision({ ...proposal, approvedOptionKey: 'missing' }, options)).toBe(false);
    expect(canConvertProposalDecision({ ...proposal, status: 'VOTING' }, options)).toBe(false);
  });

  it('retains an explicitly unknown binary outcome in an editable draft', () => {
    const fields = taskDraftFromProposalDecision({ ...proposal, approvedOptionKey: null }, [
      { key: 'yes', label: 'Yes', explanation: 'Approve' }, { key: 'no', label: 'No', explanation: 'Reject' },
    ]);
    expect(fields.body).toContain('No selected alternative was recorded for this binary poll.');
  });

  it('forwards the explicit web choice to the ordinary decision boundary and saves before refresh', async () => {
    const form = new FormData();
    form.set('slug', 'project'); form.set('proposalId', 'poll1'); form.set('approved', 'yes'); form.set('approvedOptionKey', 'large');
    await decideAction(form);
    expect(fake.app.decideProposal).toHaveBeenCalledExactlyOnceWith('owner', 'poll1', true, 'large');
    expect(fake.save).toHaveBeenCalledExactlyOnceWith(fake.app);
    expect(fake.refresh).toHaveBeenCalledWith('/p/project/proposals/poll1');
    expect(fake.save.mock.invocationCallOrder[0]).toBeLessThan(fake.refresh.mock.invocationCallOrder[0]!);
  });

  it.each([null, 'missing'])('rejects crafted conversion of an unknown comparison choice %s before createTask', async (approvedOptionKey) => {
    fake.app.getScopedProposalView.mockResolvedValue({ project: { id: 'project1' }, proposal: { ...proposal, approvedOptionKey }, options, publicationId: null });
    const form = new FormData(); form.set('slug', 'project'); form.set('proposalId', 'poll1');
    await expect(toTaskAction(form)).rejects.toThrow('redirect:/p/project/proposals/poll1?notice=changed');
    expect(fake.app.createTask).not.toHaveBeenCalled(); expect(fake.save).not.toHaveBeenCalled();
  });

  it('creates the selected comparison draft through the action and persists before redirect', async () => {
    fake.app.getScopedProposalView.mockResolvedValue({ project: { id: 'project1' }, proposal, options, publicationId: null });
    fake.app.createTask.mockResolvedValue({ id: 'task1' });
    const form = new FormData(); form.set('slug', 'project'); form.set('proposalId', 'poll1');
    await expect(toTaskAction(form)).rejects.toThrow('redirect:/p/project/tasks/task1');
    expect(fake.app.createTask).toHaveBeenCalledExactlyOnceWith('owner', 'project1', taskDraftFromProposalDecision(proposal, options));
    expect(fake.save).toHaveBeenCalledExactlyOnceWith(fake.app);
  });

});
