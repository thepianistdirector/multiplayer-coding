import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  TaskPublicationStatus,
  hasPublishedProviderReview,
  type TaskPublicationStatusData,
} from '../components/tanduna/TaskPublicationStatus';

const hash = 'a'.repeat(64);
const summary: TaskPublicationStatusData = {
  state: 'PUBLISHED',
  publicationId: 'publication-1',
  reviewStatus: 'PASSED',
  reviewEvidenceKind: 'provider',
  snapshotHash: hash,
  roadmapPosition: 1,
  dependsOnTaskIds: [],
};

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
      createElement(TaskPublicationStatus, { publication: summary, prerequisites: [], taskHrefBase: '/projects/project/quests' }),
    );
    expect(passed).toContain('<details><summary');
    expect(passed.split('<details>')[0]).not.toContain(hash);
    expect(passed).toContain(hash);
  });

  it('shows the saved wave of a submitted quest', () => {
    const status = renderToStaticMarkup(
      createElement(TaskPublicationStatus, {
        publication: { ...summary, state: 'SUBMITTED', reviewStatus: 'PENDING', reviewEvidenceKind: null, wave: { id: 'saved-wave', name: 'Frozen foundation', position: 1 } },
      }),
    );
    expect(status).toContain('Wave 1: Frozen foundation');
    expect(status).not.toContain('Reviewed by Tanduna');
  });
});
