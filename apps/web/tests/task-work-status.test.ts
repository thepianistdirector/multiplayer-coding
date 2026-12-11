import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { taskWorkStatus, type TaskWorkPublication } from '../lib/task-work-status';
import { ProjectWorkListTasks, readinessSummary, type TaskReadiness } from '../components/tanduna/ProjectWorkList';
import type { ProjectTaskPage } from '@multiplayer/server';

type TaskSummary = ProjectTaskPage['tasks'][number];

const draft: TaskWorkPublication = { state: 'DRAFT', publicationId: null, snapshotHash: null, reviewStatus: null, reviewEvidenceKind: null };
const submitted: TaskWorkPublication = { ...draft, state: 'SUBMITTED', publicationId: 'pub', snapshotHash: 'snapshot', reviewStatus: 'PENDING' };
const task = (status: TaskSummary['status'], publication?: TaskWorkPublication): TaskSummary => ({
  id: 'task', title: 'Saved task', status, available: status === 'READY' && publication?.state !== 'DRAFT' && publication?.state !== 'SUBMITTED', revision: 1, acceptanceCriteria: [], goal: '', requiredCommands: [], allowedPaths: [], claim: null,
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

  it('summarises open quests by state and says when nothing can be picked', () => {
    const counts = (over: Partial<TaskReadiness>): TaskReadiness => ({ ready: 0, available: 0, underway: 0, backlog: 0, unpublished: 0, closed: 0, open: 0, ...over });
    expect(readinessSummary(counts({ ready: 1, available: 1, underway: 1, backlog: 1, unpublished: 3, open: 6, closed: 2 })))
      .toBe('1 ready to claim, 1 waiting, 1 claimed or underway, 3 awaiting publication.');
    expect(readinessSummary(counts({ unpublished: 2, open: 2 }))).toBe('2 awaiting publication.');
    expect(readinessSummary(counts({ underway: 1, unpublished: 1, open: 2 }))).toBe('1 claimed or underway, 1 awaiting publication.');
    expect(readinessSummary(counts({}))).toBe('No quests yet.');
    expect(readinessSummary(counts({ closed: 1 }))).toBe('All quests done or cancelled.');
  });

  it('distinguishes a waiting quest from a ready one even when both are saved as READY', () => {
    const waiting = { ...task('READY'), available: false };
    const html = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [waiting] }));
    expect(html).toContain('>Waiting<');
    expect(html).not.toContain('>Ready<');
    const backlog = { ...task('BACKLOG'), available: true };
    expect(renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [backlog] }))).toContain('>Backlog<');
    expect(readinessSummary({ open: 2, ready: 2, available: 1, closed: 0, backlog: 0, underway: 0, unpublished: 0 }))
      .toBe('1 ready to claim, 1 waiting.');
  });

  it('renders publication-aware row labels and unchanged saved brief links', () => {
    for (const [publication, label] of [[draft, 'Draft'], [submitted, 'Awaiting review']] as const) {
      const html = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [task('READY', publication)] }));
      expect(html).toContain(`>${label}</span>`);
      expect(html).not.toContain('>Ready<');
      expect(html).toContain('/projects/project/quests/task/brief');
      // The revision number is bookkeeping; the quest page keeps it under Quest details.
      expect(html).not.toContain('rev 1');
      expect(html).toContain('Manual check');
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

  it('ends the facts on a fact when there is no path chip, so no separator dangles', () => {
    const html = renderToStaticMarkup(createElement(ProjectWorkListTasks, { slug: 'project', tasks: [task('READY')] }));
    // CSS draws a separator after every fact that is not the last child, and a trailing <wbr> counts as one.
    expect(html).toContain('Manual check</span></p>');
  });
});
