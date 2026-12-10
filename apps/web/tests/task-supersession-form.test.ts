import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract, TaskSupersession } from '@multiplayer/server';
import { TaskSupersessionForm } from '../components/tanduna/TaskSupersessionForm';
import { TaskSupersessionNotice } from '../components/tanduna/TaskSupersessionNotice';
import { PublicTaskBrief } from '../components/tanduna/PublicTaskBrief';
import {
  legacyTaskCanBeSuperseded,
  replacementPlanPage,
  supersessionTaskView,
  submitTaskSupersession,
  type SupersessionDependencies,
} from '../lib/task-supersession-form';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
type Task = Awaited<ReturnType<AppContract['getScopedTask']>>['task'];
const task: Task = {
  id: 'task-original',
  projectId: 'project-one',
  title: 'Original task',
  revision: 1,
  revisionId: 'revision-original',
  revisionHash: 'original-hash',
  status: 'READY',
  modelRequirement: {
    allowed: [{ provider: 'openai', model: 'gpt-6-astra', minEffort: 'high' }],
    note: 'Preserve this note.',
  },
  claim: null,
  supersession: null,
  fields: {
    title: 'Original task',
    goal: 'Original goal',
    body: 'Original preserved instructions.',
    acceptanceCriteria: ['Keep original acceptance'],
    repositoryId: null,
    baseSha: null,
    allowedPaths: [],
    prohibitedPaths: [],
    requiredCommands: [],
    networkPolicy: 'none',
    secretScope: [],
    maxExecutionPermissions: [],
    expectedArtifactType: null,
  },
  createdAt: 1,
  updatedAt: 1,
} as Task;
const publication = {
  state: 'LEGACY_UNREVIEWED' as const,
  publicationId: null,
  reviewStatus: null,
  reviewEvidenceKind: null,
  snapshotHash: null,
  roadmapPosition: null,
  dependsOnTaskIds: [],
};
const expected = {
  revisionId: task.revisionId,
  revisionHash: task.revisionHash,
  status: 'READY' as const,
  modelRequirement: task.modelRequirement,
};
const sup: TaskSupersession = {
  replacementPublicationId: 'plan-published',
  replacementProposalId: 'poll-published',
  replacementSnapshotHash: 'frozen-hash',
  replacementPlanTitle: 'Frozen replacement title',
  previousStatus: 'READY',
  taskRevisionId: task.revisionId,
  taskRevisionHash: task.revisionHash,
  reason: '  New plan replaces this scope.\nKeep the old instructions.  ',
  createdBy: 'maintainer-one',
  createdAt: Date.UTC(2026, 8, 6, 1, 2, 3),
};
const saved = { ...task, status: 'CANCELLED' as const, supersession: sup };
function data() {
  const value = new FormData();
  value.set('expected', JSON.stringify(expected));
  value.set('replacementPublicationId', sup.replacementPublicationId);
  value.set('reason', sup.reason);
  return value;
}
function deps(): SupersessionDependencies {
  return {
    read: vi.fn(async () => ({ project: { visibility: 'PUBLIC' }, task })),
    allowed: vi.fn(async () => true),
    update: vi.fn(async () => saved),
    persist: vi.fn(async () => {}),
    revalidate: vi.fn(),
  };
}

describe('ordinary planning task supersession form', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());
  it('offers planning closure only for unclaimed open legacy metadata and keeps expected model bytes', () => {
    expect(legacyTaskCanBeSuperseded(task, publication)).toBe(true);
    expect(supersessionTaskView(task, publication).expected).toEqual(expected);
    for (const other of [
      { ...task, status: 'DONE' },
      { ...task, status: 'CANCELLED' },
      { ...task, claim: { userId: 'someone' } },
      saved,
    ])
      expect(legacyTaskCanBeSuperseded(other as Task, publication)).toBe(false);
    expect(legacyTaskCanBeSuperseded(task, { ...publication, state: 'DRAFT' })).toBe(false);
    expect(legacyTaskCanBeSuperseded(task, { ...publication, publicationId: 'plan' })).toBe(false);
  });
  it('reduces bounded published-plan pages to title/date/link DTOs and keeps cursor recovery', () => {
    const plan = {
      id: 'plan-published',
      proposalId: 'poll-published',
      status: 'PUBLISHED',
      publishedAt: 123,
      request: { snapshot: { approval: { title: 'Frozen title' }, tasks: ['large snapshot'] } },
      review: { secretFixture: 'not client DTO' },
    };
    const page = replacementPlanPage({
      plans: [plan, { ...plan, id: 'pending', status: 'PENDING', publishedAt: null }],
      nextCursor: 'next',
      reset: true,
    } as unknown as Awaited<ReturnType<AppContract['listPublishedTaskPlans']>>);
    expect(page).toEqual({
      plans: [
        {
          id: 'plan-published',
          proposalId: 'poll-published',
          title: 'Frozen title',
          publishedAt: 123,
        },
      ],
      nextCursor: 'next',
      reset: true,
    });
  });
  it('requires explicit selection and validates codepoints without trimming the reason', async () => {
    const dependencies = deps();
    const value = data();
    value.set('replacementPublicationId', '');
    expect(await submitTaskSupersession(task.id, value, dependencies)).toMatchObject({
      status: 'invalid',
      values: { reason: sup.reason },
    });
    value.set('replacementPublicationId', sup.replacementPublicationId);
    value.set('reason', '🌱'.repeat(2001));
    expect(await submitTaskSupersession(task.id, value, dependencies)).toMatchObject({
      status: 'invalid',
    });
    expect(dependencies.update).not.toHaveBeenCalled();
  });
  it('awaits persistence and exact readback before confirming the original expected revision', async () => {
    const dependencies = deps();
    let persisted = false;
    dependencies.read = vi
      .fn()
      .mockResolvedValueOnce({ project: { visibility: 'PUBLIC' }, task })
      .mockImplementationOnce(async () => {
        expect(persisted).toBe(true);
        return { project: { visibility: 'PUBLIC' }, task: saved };
      });
    dependencies.persist = vi.fn(async () => {
      persisted = true;
    });
    expect(await submitTaskSupersession(task.id, data(), dependencies)).toEqual({
      status: 'saved',
      supersession: sup,
    });
    expect(dependencies.update).toHaveBeenCalledWith({
      taskId: task.id,
      expected,
      replacementPublicationId: sup.replacementPublicationId,
      reason: sup.reason,
    });
  });
  it('keeps the selected plan reason and original expected model after a stale conflict', async () => {
    const dependencies = deps();
    dependencies.update = vi.fn(async () => {
      throw new DomainError('CONFLICT', 'Changed model');
    });
    expect(await submitTaskSupersession(task.id, data(), dependencies)).toMatchObject({
      status: 'rejected',
      values: {
        expected,
        replacementPublicationId: sup.replacementPublicationId,
        reason: sup.reason,
      },
    });
    expect(dependencies.persist).not.toHaveBeenCalled();
    expect(dependencies.update).toHaveBeenCalledTimes(1);
  });
  it('retains values without success when persistence or readback cannot be confirmed', async () => {
    for (const mode of ['persistence', 'readback', 'different']) {
      const dependencies = deps();
      if (mode === 'persistence')
        dependencies.persist = vi.fn(async () => {
          throw new Error('fixture disk failure');
        });
      else if (mode === 'readback')
        dependencies.read = vi
          .fn()
          .mockResolvedValueOnce({ project: { visibility: 'PUBLIC' }, task })
          .mockRejectedValueOnce(new Error('readback failed'));
      else
        dependencies.read = vi
          .fn()
          .mockResolvedValueOnce({ project: { visibility: 'PUBLIC' }, task })
          .mockResolvedValueOnce({
            project: { visibility: 'PUBLIC' },
            task: { ...saved, supersession: { ...sup, reason: 'different' } },
          });
      expect(await submitTaskSupersession(task.id, data(), dependencies)).toMatchObject({
        status: 'uncertain',
        values: { expected, reason: sup.reason },
      });
    }
  });
  it('does not write from unavailable public editing access', async () => {
    const dependencies = deps();
    dependencies.allowed = vi.fn(async () => false);
    expect(await submitTaskSupersession(task.id, data(), dependencies)).toMatchObject({
      status: 'rejected',
    });
    expect(dependencies.update).not.toHaveBeenCalled();
  });
  it('renders no default plan selection and offers bounded paging and explicit task reload', () => {
    const html = renderToStaticMarkup(
      React.createElement(TaskSupersessionForm, {
        slug: 'fixture',
        initialTask: supersessionTaskView(task, publication),
        initialPlans: {
          plans: [
            { id: 'p1', proposalId: 'poll1', title: 'Published alternative', publishedAt: 1 },
          ],
          nextCursor: 'older',
          reset: false,
        },
        actions: { submit: vi.fn(), list: vi.fn(), reload: vi.fn() },
      }),
    );
    expect(html).toContain('No replacement selected.');
    expect(html).toContain('href="/projects/fixture/roadmap?plans=1#plan-p1"');
    expect(html).toContain('Older plans');
    expect(html).toContain('Reload saved quest');
    expect(html).not.toContain('checked=""');
    expect(html).toContain('name="expected"');
  });
  it('hides the form of an ineligible task without removing it, and keeps reload in view', () => {
    const render = (eligible: boolean) =>
      renderToStaticMarkup(
        React.createElement(TaskSupersessionForm, {
          slug: 'fixture',
          initialTask: { ...supersessionTaskView(task, publication), eligible },
          initialPlans: { plans: [], nextCursor: null, reset: false },
          initialPlanError: 'Published plans could not be loaded. Retry the list below.',
          actions: { submit: vi.fn(), list: vi.fn(), reload: vi.fn() },
        }),
      );
    const ineligible = render(false);
    expect(ineligible).toContain('This saved quest is no longer eligible.');
    expect(ineligible).toMatch(/<div hidden="">\s*<form/);
    expect(ineligible).toContain('name="reason"');
    expect(ineligible.split('</form>')[1]).toContain('Reload saved quest');
    // The list error names a control inside the hidden form, so it hides with it.
    expect(ineligible).not.toContain('Retry the list below.');
    const eligible = render(true);
    expect(eligible).not.toContain('hidden=""');
    expect(eligible).toContain('Retry the list below.');
  });
  it('shows recorded replacement reason actor UTC and preserved original instructions', () => {
    const html = renderToStaticMarkup(
      React.createElement(TaskSupersessionNotice, { slug: 'fixture', supersession: sup }),
    );
    expect(html).toContain('Superseded · Not completed');
    expect(html).toContain('href="/projects/fixture/roadmap?plans=1"');
    expect(html).toContain('Frozen replacement title');
    expect(html).toContain('maintainer-one');
    expect(html).toContain('2026-09-06 01:02:03 UTC');
    expect(html).toContain('The original instructions remain here as');
    expect(html).toContain('says whether they were reviewed');
    const project = {
      name: 'Fixture',
      slug: 'fixture',
      visibility: 'PUBLIC',
      licenseSpdx: null,
    } as Awaited<ReturnType<AppContract['getScopedTask']>>['project'];
    const page = renderToStaticMarkup(
      React.createElement(PublicTaskBrief, { project, task: saved, publication }),
    );
    expect(page).toContain('Original preserved instructions.');
    expect(page).toContain('<span>Unreviewed</span>');
    expect(page).toContain('Unavailable to claim');
    expect(page).not.toContain('Claiming work is a separate step');
  });
  it('uses publication display state instead of Ready on a draft or submitted public detail', () => {
    const project = { name: 'Fixture', slug: 'fixture', visibility: 'PUBLIC', licenseSpdx: null } as Awaited<ReturnType<AppContract['getScopedTask']>>['project'];
    for (const [state, label] of [['DRAFT', 'Draft'], ['SUBMITTED', 'Awaiting review']] as const) {
      const html = renderToStaticMarkup(React.createElement(PublicTaskBrief, { project, task, publication: { ...publication, state } }));
      expect(html).toContain(`>${label}</span>`);
      expect(html).not.toContain('>Ready</span>');
      expect(html).toContain('Claims open after publication.');
      expect(html).not.toContain('to claim or release work.');
    }
  });

});
