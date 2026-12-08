import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskPublication, TaskPublicationDraft } from '@multiplayer/server';
import { TaskWaveEditor } from '../components/tanduna/TaskWaveEditor';
import { TaskPublicationPlan } from '../components/tanduna/TaskPublicationPlan';
import { TaskPublicationStatus } from '../components/tanduna/TaskPublicationStatus';
import {
  assignPlanTask,
  editableTaskPlan,
  movePlanTask,
  movePlanWave,
  removePlanTask,
  removePlanWave,
  requireTaskDraftResult,
  savedTaskPlanInput,
  selectedPlanTasks,
  taskPlanProblem,
} from '../lib/task-publication-draft-web';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const draft: TaskPublicationDraft = {
  projectId: 'project',
  proposalId: 'poll',
  revision: 3,
  updatedAt: 1,
  updatedBy: 'owner',
  plan: {
    optionKey: 'build',
    waves: [
      { id: 'wave-saved-a', name: 'Foundation', taskIds: ['task-a', 'task-b'] },
      { id: 'wave-saved-b', name: 'Delivery', taskIds: ['task-c'] },
    ],
    unassignedTaskIds: ['task-d'],
    dependencies: [{ taskId: 'task-c', dependsOnTaskIds: ['task-a'] }],
  },
};
const fields = {
  title: 'Frozen task',
  goal: 'Saved objective',
  body: 'Saved instructions',
  acceptanceCriteria: ['Saved criterion'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: [],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'draft_pull_request',
};
const publication = {
  id: 'pub',
  projectId: 'project',
  proposalId: 'poll',
  optionKey: 'build',
  status: 'SUBMITTED',
  request: {
    requestId: 'req',
    snapshotHash: 'hash',
    snapshot: {
      schemaVersion: 2,
      projectId: 'project',
      approval: {
        proposalId: 'poll',
        proposalRevision: 1,
        optionKey: 'build',
        title: 'Frozen poll',
        body: 'Body',
      },
      waves: [{ id: 'saved-wave', name: 'Frozen foundation' }],
      tasks: [
        {
          taskId: 'task-a',
          revision: 1,
          revisionId: 'rev',
          fields,
          modelRequirement: null,
          dependsOnTaskIds: [],
          waveId: 'saved-wave',
        },
      ],
    },
  },
  review: {
    status: 'PENDING',
    requestId: 'req',
    snapshotHash: 'hash',
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    reason: 'disabled',
  },
} as TaskPublication;
const actions = {
  get: vi.fn(),
  save: vi.fn(),
  submit: vi.fn(),
  review: vi.fn(),
  getPublication: vi.fn(),
};

describe('named wave preparation UI', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());
  it('keeps saved wave IDs and task order while sending no client-only keys', () => {
    const editor = editableTaskPlan(draft.plan);
    const changed = movePlanWave(editor, 'wave-saved-b', -1);
    const payload = savedTaskPlanInput(changed);
    expect(payload.waves.map((wave) => wave.id)).toEqual(['wave-saved-b', 'wave-saved-a']);
    expect(selectedPlanTasks(payload)).toEqual(['task-c', 'task-a', 'task-b', 'task-d']);
    expect(payload.waves[0]).not.toHaveProperty('key');
    expect(savedTaskPlanInput(editor)).toEqual(draft.plan);
    expect(draft.plan.waves[0]!.taskIds).toEqual(['task-a', 'task-b']);
  });
  it('moves assignments and task order without losing dependencies, and removes stale dependency references explicitly', () => {
    const editor = editableTaskPlan(draft.plan);
    const assigned = assignPlanTask(editor, 'task-d', 'wave-saved-a');
    expect(selectedPlanTasks(assigned)).toEqual(['task-a', 'task-b', 'task-d', 'task-c']);
    const reordered = movePlanTask(assigned, 'task-d', -1);
    expect(reordered.waves[0]!.taskIds).toEqual(['task-a', 'task-d', 'task-b']);
    expect(reordered.dependencies).toEqual(draft.plan.dependencies);
    const removedWave = removePlanWave(reordered, 'wave-saved-a');
    expect(removedWave.unassignedTaskIds).toEqual(['task-a', 'task-d', 'task-b']);
    expect(removedWave.dependencies).toEqual(draft.plan.dependencies);
    expect(removePlanTask(removedWave, 'task-a').dependencies).toEqual([
      { taskId: 'task-c', dependsOnTaskIds: [] },
    ]);
  });
  it('allows empty named preparation waves but prevents missing names, tasks and options at submission', () => {
    const editor = editableTaskPlan();
    editor.waves.push({ key: 'new-1', name: 'Prepare', taskIds: [] });
    expect(taskPlanProblem(savedTaskPlanInput(editor))).toBeNull();
    expect(taskPlanProblem(savedTaskPlanInput(editor), true)).toContain('poll option');
    editor.optionKey = 'build';
    editor.unassignedTaskIds = ['task-a'];
    expect(taskPlanProblem(savedTaskPlanInput(editor), true)).toContain('empty waves');
    editor.waves[0]!.name = '   ';
    expect(taskPlanProblem(savedTaskPlanInput(editor))).toContain('name');
    expect(editableTaskPlan(draft.plan, 'other-task').unassignedTaskIds).toEqual(['task-d']);
  });
  it('renders saved revision, separate save/submit, keyboard reorder controls and explicit replacement consent', () => {
    const html = renderToStaticMarkup(
      createElement(TaskWaveEditor, {
        proposalId: 'poll',
        pollStatus: 'DISCUSSION',
        options: [{ key: 'build', label: 'Build' }],
        tasks: ['a', 'b', 'c', 'd'].map((id) => ({ id: `task-${id}`, title: `Task ${id}` })),
        initialDraft: draft,
        reviewMode: 'disabled',
        actions,
      }),
    );
    for (const text of [
      'Saved revision 3',
      'Save draft plan',
      'Submit saved plan for review',
      'Move wave 1 down',
      'Wave for Task a',
      'Dependencies for Task c',
      'Reload saved plan',
      'Review is not enabled on this server',
    ])
      expect(html).toContain(text);
    expect(html).toContain('disabled="">Submit saved plan for review');
    const fresh = renderToStaticMarkup(
      createElement(TaskWaveEditor, {
        proposalId: 'poll',
        pollStatus: 'DISCUSSION',
        options: [],
        tasks: [],
        initialDraft: null,
        reviewMode: 'disabled',
        actions,
      }),
    );
    expect(fresh).toContain('Replace my local edits with the saved plan when I reload.');
    expect(fresh).toContain('Local draft · Not saved');
  });
  it('shows only the notice once voting has opened with no saved plan, and keeps a saved plan visible read-only', () => {
    const render = (initialDraft: TaskPublicationDraft | null) =>
      renderToStaticMarkup(
        createElement(TaskWaveEditor, {
          proposalId: 'poll',
          pollStatus: 'VOTING',
          options: [{ key: 'build', label: 'Build' }],
          tasks: ['a', 'b', 'c', 'd'].map((id) => ({ id: `task-${id}`, title: `Task ${id}` })),
          initialDraft,
          reviewMode: 'disabled',
          actions,
        }),
      );
    const empty = render(null);
    expect(empty).toContain('Voting has opened, so this plan is read-only.');
    expect(empty).toContain('No plan was saved before voting opened.');
    for (const control of ['Local draft', 'Draft task to add', 'Add named wave', 'Save draft plan', 'Submit saved plan for review', 'Reload saved plan'])
      expect(empty).not.toContain(control);
    const saved = render(draft);
    expect(saved).toContain('Voting has opened, so this plan is read-only.');
    expect(saved).toContain('Saved revision 3');
    expect(saved).toContain('Foundation');
    expect(saved).not.toContain('No plan was saved before voting opened.');
  });
  it('renders wave names only from the frozen versioned plan and leaves historical V1 unassigned', () => {
    const html = renderToStaticMarkup(
      createElement(TaskPublicationPlan, { publication, optionLabel: 'Build' }),
    );
    expect(html).toContain('Wave 1: Frozen foundation');
    expect(html).toContain('Saved criterion');
    expect(html).not.toContain('<input');
    const old = structuredClone(publication);
    const snapshot = old.request.snapshot as unknown as Record<string, unknown>;
    snapshot.schemaVersion = 1;
    delete snapshot.waves;
    (snapshot.tasks as Array<Record<string, unknown>>).forEach((task) => delete task.waveId);
    const legacy = renderToStaticMarkup(
      createElement(TaskPublicationPlan, { publication: old, optionLabel: 'Build' }),
    );
    expect(legacy).toContain('Unassigned — no wave was recorded.');
    expect(legacy).not.toContain('Frozen foundation');
    const status = renderToStaticMarkup(
      createElement(TaskPublicationStatus, {
        publication: {
          state: 'SUBMITTED',
          publicationId: 'pub',
          reviewStatus: 'PENDING',
          reviewEvidenceKind: null,
          snapshotHash: 'hash',
          roadmapPosition: 1,
          dependsOnTaskIds: [],
          wave: { id: 'saved-wave', name: 'Frozen foundation', position: 1 },
        },
      }),
    );
    expect(status).toContain('Wave 1: Frozen foundation');
    expect(status).not.toContain('Reviewed by Tanduna');
  });
  it('rejects a failed transport response as failure rather than a saved draft', async () => {
    await expect(
      requireTaskDraftResult(
        Promise.resolve({
          ok: false,
          error: 'The saved roadmap draft changed. Reload it before saving.',
        }),
      ),
    ).rejects.toThrow('saved roadmap draft changed');
    await expect(requireTaskDraftResult(Promise.reject(new Error('offline')))).rejects.toThrow(
      'offline',
    );
    await expect(
      requireTaskDraftResult(Promise.resolve({ ok: true, value: draft })),
    ).resolves.toEqual(draft);
  });
});
