import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  TaskPublicationPanel,
  publicationReviewLabel,
  reloadPublication,
  type PublicationView,
} from '../components/tanduna/TaskPublicationPanel';
import {
  TaskPublicationStatus,
  hasPublishedProviderReview,
  type TaskPublicationStatusData,
} from '../components/tanduna/TaskPublicationStatus';

const hash = 'a'.repeat(64);
const publication: PublicationView = {
  id: 'publication-1',
  proposalId: 'poll-1',
  optionKey: 'option-a',
  status: 'SUBMITTED',
  request: {
    requestId: 'request-1',
    snapshotHash: hash,
    snapshot: {
      tasks: [{ taskId: 'task-1', dependsOnTaskIds: [], fields: { title: 'First task' } }],
    },
  },
  review: {
    requestId: 'request-1',
    snapshotHash: hash,
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    status: 'PENDING',
    reason: 'disabled',
  },
};
const summary: TaskPublicationStatusData = {
  state: 'PUBLISHED',
  publicationId: 'publication-1',
  reviewStatus: 'PASSED',
  reviewEvidenceKind: 'provider',
  snapshotHash: hash,
  roadmapPosition: 1,
  dependsOnTaskIds: [],
};
const tasks = [
  { id: 'task-1', title: 'First task' },
  { id: 'task-2', title: 'Second task' },
];
const polls = [
  {
    id: 'poll-1',
    title: 'A poll in discussion',
    status: 'DISCUSSION',
    options: [{ key: 'option-a', label: 'Exact option A' }],
  },
  {
    id: 'poll-voting',
    title: 'Already voting',
    status: 'VOTING',
    options: [{ key: 'yes', label: 'Yes' }],
  },
];

describe('ordinary task publication presentation', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('requires a published provider pass before displaying the public review badge', () => {
    // Synthetic render data checks the condition; it is not a provider review record.
    expect(hasPublishedProviderReview(summary)).toBe(true);
    const passed = renderToStaticMarkup(
      createElement(TaskPublicationStatus, { publication: summary }),
    );
    expect(passed).toContain('<span>Reviewed</span>');
    for (const data of [
      { ...summary, state: 'SUBMITTED' as const },
      { ...summary, reviewEvidenceKind: 'fixture' as const },
      { ...summary, reviewEvidenceKind: null },
      { ...summary, snapshotHash: null },
      { ...summary, reviewStatus: 'CHANGES_REQUESTED' as const },
    ]) {
      expect(hasPublishedProviderReview(data)).toBe(false);
      expect(
        renderToStaticMarkup(createElement(TaskPublicationStatus, { publication: data })),
      ).not.toContain('<span>Reviewed</span>');
    }
  });

  it('labels legacy work unreviewed and keeps hashes contextual in a disclosure', () => {
    const legacy = renderToStaticMarkup(
      createElement(TaskPublicationStatus, {
        publication: {
          ...summary,
          state: 'LEGACY_UNREVIEWED',
          publicationId: null,
          snapshotHash: null,
          reviewStatus: null,
          reviewEvidenceKind: null,
        },
      }),
    );
    expect(legacy).toContain('Unreviewed');
    expect(legacy).not.toContain('<details>');
    const passed = renderToStaticMarkup(
      createElement(TaskPublicationStatus, { publication: summary, prerequisites: [], taskHrefBase: '/p/project/tasks' }),
    );
    expect(passed).toContain('<details><summary');
    expect(passed.split('<details>')[0]).not.toContain(hash);
    expect(passed).toContain(hash);
  });

  it('distinguishes review phases and refuses fixture or mismatched passing evidence', () => {
    for (const [status, label] of [
      ['PENDING', 'Review pending'],
      ['RUNNING', 'Review running'],
      ['FAILED', 'Review failed'],
      ['CHANGES_REQUESTED', 'Changes requested'],
    ] as const) {
      expect(
        publicationReviewLabel({ ...publication, review: { ...publication.review, status } }),
      ).toBe(label);
    }
    const reviewed: PublicationView = {
      ...publication,
      review: {
        ...publication.review,
        status: 'PASSED',
        evidence: { kind: 'fixture', model: 'fixture', responseId: 'fixture-1' },
      },
    };
    expect(publicationReviewLabel(reviewed)).toBe('Fixture review only · Not approved');
    expect(
      publicationReviewLabel({
        ...reviewed,
        review: {
          ...reviewed.review,
          snapshotHash: 'different',
          evidence: { kind: 'provider', model: 'synthetic', responseId: 'synthetic' },
        },
      }),
    ).toBe('Review evidence not confirmed');
  });

  it('starts with one selected task and only polls in discussion without invoking actions', () => {
    const action = vi.fn();
    const html = renderToStaticMarkup(
      createElement(TaskPublicationPanel, {
        initialTaskId: 'task-1',
        tasks,
        polls,
        actions: { submit: action, review: action, get: action },
      }),
    );
    expect(html).toContain('A poll in discussion');
    expect(html).not.toContain('Already voting');
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toContain('No dependencies in this single-task set.');
    expect(html).toContain('submission freezes these quests and this poll');
    expect(action).not.toHaveBeenCalled();
  });

  it('freezes acknowledged submissions and keeps disabled or fixture review truthful', () => {
    const action = vi.fn();
    const html = renderToStaticMarkup(
      createElement(TaskPublicationPanel, {
        initialTaskId: 'task-1',
        tasks,
        polls,
        initialPublication: publication,
        actions: { submit: action, review: action, get: action },
      }),
    );
    expect(html).toContain('Submitted quest content and the linked poll are frozen');
    expect(html).toContain('No review has been recorded yet. The maintainer who submitted this plan can have their own agent review it');
    expect(html).not.toContain('Submit frozen task set');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('Reviewed by Tanduna');
    expect(action).not.toHaveBeenCalled();
  });

  it('offers a stalled-running retry while retaining running status and the server deadline', () => {
    const action = vi.fn();
    const running: PublicationView = {
      ...publication,
      review: { ...publication.review, status: 'RUNNING' },
      reviewAttempt: { id: 'attempt-1', startedAt: 1788600000000, retryAfter: 1788600060000 },
    };
    const html = renderToStaticMarkup(
      createElement(TaskPublicationPanel, {
        initialTaskId: 'task-1',
        tasks,
        polls,
        initialPublication: running,
        reviewAvailable: true,
        actions: { submit: action, review: action, get: action },
      }),
    );
    expect(html).toContain('Review running');
    expect(html).toContain('Retry stalled review');
    expect(html).toContain(new Date(running.reviewAttempt!.retryAfter).toISOString());
    expect(html).toContain('The server decides when a retry is eligible');
    expect(html).not.toContain('Review failed');
    expect(html).not.toContain('Reviewed by Tanduna');
    expect(action).not.toHaveBeenCalled();
    const legacyRunning = renderToStaticMarkup(
      createElement(TaskPublicationPanel, {
        initialTaskId: 'task-1',
        tasks,
        polls,
        initialPublication: { ...running, reviewAttempt: undefined },
        reviewAvailable: true,
        actions: { submit: action, review: action, get: action },
      }),
    );
    expect(legacyRunning).toContain('Retry stalled review');
    const disabledProvider = renderToStaticMarkup(
      createElement(TaskPublicationPanel, {
        initialTaskId: 'task-1',
        tasks,
        polls,
        initialPublication: running,
        reviewAvailable: false,
        actions: { submit: action, review: action, get: action },
      }),
    );
    expect(
      disabledProvider.match(/<button[^>]*>Retry stalled review<\/button>/)?.[0],
    ).not.toContain('disabled');
  });

  it('uses authoritative reload and rejects a changed publication or snapshot', async () => {
    const get = vi.fn().mockResolvedValue(publication);
    await expect(reloadPublication(publication, get)).resolves.toEqual(publication);
    expect(get).toHaveBeenCalledWith('publication-1');
    await expect(
      reloadPublication(publication, vi.fn().mockRejectedValue(new Error('Read failed'))),
    ).rejects.toThrow('Read failed');
    for (const changed of [
      { ...publication, id: 'other' },
      { ...publication, request: { ...publication.request, snapshotHash: 'changed' } },
    ]) {
      await expect(
        reloadPublication(publication, vi.fn().mockResolvedValue(changed)),
      ).rejects.toThrow('could not be confirmed');
    }
  });
});
