import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { taskWorkStatus, type TaskWorkPublication } from '../lib/task-work-status';
import { ProjectWorkListTasks, taskReadiness, readinessAction, readinessHelp, readinessSummary } from '../components/tanduna/ProjectWorkList';
import type { TaskSummary } from '../lib/scoped';

const draft: TaskWorkPublication = { state: 'DRAFT', publicationId: null, snapshotHash: null, reviewStatus: null, reviewEvidenceKind: null };
const submitted: TaskWorkPublication = { ...draft, state: 'SUBMITTED', publicationId: 'pub', snapshotHash: 'snapshot', reviewStatus: 'PENDING' };
const task = (status: TaskSummary['status'], publication?: TaskWorkPublication): TaskSummary => ({
  id: 'task', title: 'Saved task', status, revision: 1, acceptanceCriteria: [], goal: '', requiredCommands: [], allowedPaths: [], claim: null,
  ...(publication ? { publication: { ...publication, roadmapPosition: null, dependsOnTaskIds: [] } } : {}),
} as TaskSummary);

describe('ordinary publication-aware task readiness', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());

  it('displays drafts and each submitted review state without claiming work readiness', () => {
    expect(taskWorkStatus('READY', draft)).toBe('DRAFT');
    for (const [reviewStatus, expected] of [
      ['PENDING', 'AWAITING_REVIEW'], ['RUNNING', 'REVIEW_RUNNING'],
      ['CHANGES_REQUESTED', 'CHANGES_REQUESTED'], ['FAILED', 'REVIEW_FAILED'],
    ] as const) expect(taskWorkStatus('READY', { ...submitted, reviewStatus })).toBe(expected);
    expect(taskWorkStatus('READY', { ...submitted, reviewStatus: null })).toBe('AWAITING_REVIEW');
  });

  it('requires bound provider pass metadata before displaying awaiting approval', () => {
    const passed = { ...submitted, reviewStatus: 'PASSED' as const, reviewEvidenceKind: 'provider' as const };
    expect(taskWorkStatus('READY', passed)).toBe('AWAITING_APPROVAL');
    for (const missing of [{ publicationId: null }, { snapshotHash: null }, { reviewEvidenceKind: null }, { reviewEvidenceKind: 'fixture' as const }]) {
      expect(taskWorkStatus('READY', { ...passed, ...missing })).toBe('AWAITING_REVIEW');
    }
    expect(taskWorkStatus('READY', { ...passed, state: 'DRAFT' })).toBe('DRAFT');
  });

  it('preserves terminal priority and published or legacy saved work statuses', () => {
    for (const status of ['DONE', 'CANCELLED']) {
      expect(taskWorkStatus(status, draft)).toBe(status);
      expect(taskWorkStatus(status, submitted)).toBe(status);
    }
    for (const status of ['BACKLOG', 'READY', 'CLAIMED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'DONE', 'CANCELLED']) {
      for (const state of ['PUBLISHED', 'LEGACY_UNREVIEWED'] as const) expect(taskWorkStatus(status, { ...draft, state })).toBe(status);
      expect(taskWorkStatus(status, null)).toBe(status);
      expect(taskWorkStatus(status)).toBe(status);
    }
  });

  it('keeps all open categories disjoint and includes unpublished tasks in mixed summaries', () => {
    const counts = taskReadiness([
      task('READY', draft), task('BACKLOG', submitted), task('IN_PROGRESS', submitted),
      task('READY', { ...draft, state: 'PUBLISHED' }), task('BACKLOG'), task('CLAIMED'),
      task('DONE', draft), task('CANCELLED', submitted),
    ]);
    expect(counts).toEqual({ ready: 1, underway: 1, backlog: 1, unpublished: 3, open: 6, closed: 2 });
    expect(counts.ready + counts.underway + counts.backlog + counts.unpublished).toBe(counts.open);
    expect(readinessSummary(counts)).toContain('3 awaiting publication');
    expect(readinessHelp(counts)).toContain('3 quests await publication');
    expect(readinessAction(counts)).toBe('Pick a Ready quest');
  });

  it('never offers to pick or claim an unpublished-only list and preserves empty and closed messaging', () => {
    const counts = taskReadiness([task('READY', draft), task('READY', submitted)]);
    expect(readinessSummary(counts)).toBe('2 awaiting publication.');
    expect(readinessAction(counts)).toBe('See unpublished quests');
    expect(readinessHelp(counts)).toBe('2 quests await publication and cannot be claimed.');
    expect(readinessSummary(taskReadiness([]))).toBe('No quests yet.');
    expect(readinessSummary(taskReadiness([task('DONE', draft)]))).toContain('All quests done or cancelled');
    const mixed = taskReadiness([task('READY', draft), task('IN_PROGRESS')]);
    expect(readinessHelp(mixed)).toContain('1 quest awaits publication and cannot be claimed.');
    expect(readinessSummary(mixed)).not.toContain('Ready');
  });

  it('renders publication-aware row labels and unchanged saved brief links', () => {
    for (const [publication, label] of [[draft, 'Draft'], [submitted, 'Awaiting review']] as const) {
      const html = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [task('READY', publication)] }));
      expect(html).toContain(`>${label}</span>`);
      expect(html).not.toContain('>Ready<');
      expect(html).toContain('/p/project/tasks/task/brief');
      expect(html).toContain('rev 1');
    }
    // A draft row says "Draft" once, in its status tag, not again in the facts line.
    const draftRow = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [task('READY', draft)] }));
    expect(draftRow.match(/>Draft</g)).toHaveLength(1);
    const doneDraft = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [task('DONE', draft)] }));
    expect(doneDraft).toContain('>Draft</span>');
    const html = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [task('READY', { ...draft, state: 'LEGACY_UNREVIEWED' })] }));
    expect(html).toContain('>Ready<');
    expect(html).toContain('Unreviewed');
  });

  it('keeps the fact separator outside the path chip', () => {
    const fenced = { ...task('READY'), allowedPaths: ['**', 'src/**'] } as TaskSummary;
    const html = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [fenced] }));
    // The separator is drawn before each fact span, so the chip must sit inside its span, not be one.
    expect(html).toContain('<span><code class="td-row-fence">src/**</code></span>');
  });
});
