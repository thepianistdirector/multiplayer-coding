import { createHistoryApp } from '../../../packages/server/tests/helpers/history/app';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import type { TaskPublicationReviewAdapter } from '../../../packages/server/tests/helpers/history/review';
import { preparePublicationReadFixture } from '../../../packages/server/tests/helpers/publication-read-fixture';

import { HumanRoadmap } from '../components/tanduna/HumanRoadmap';
import { waveDateRange } from '../components/tanduna/wave-dates';

// TD-107: waves carry optional start and end days instead of packing dates into the name.
const fields = (title: string): TaskRevisionFields => ({
  title, goal: `Goal of ${title}`, body: 'Saved instructions.', acceptanceCriteria: ['Done'], repositoryId: null, baseSha: null,
  allowedPaths: ['docs/**'], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
});

// Local transcript: product state only; no provider is called.
const reviewer: TaskPublicationReviewAdapter = {
  mode: 'responses',
  async review(request) {
    return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1,
      summary: 'Synthetic fixture', limitations: ['No provider called'], findings: [],
      evidence: { kind: 'provider', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
  },
};

async function fixture() {
  const app = await createHistoryApp();
  await app.createSeedUser({ id: 'owner', email: 'owner@waves.test', username: 'waves_owner', displayName: 'Owner', password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'Dated waves', slug: 'dated-waves', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  Object.assign(app.adapters, { taskPublicationReview: reviewer });
  const tasks = [await app.createTask('owner', project.id, fields('Lay the ground')), await app.createTask('owner', project.id, fields('Build on it'))];
  await preparePublicationReadFixture(app, { id: project.id }, tasks);
  const poll = await app.createProposal('owner', project.id, 'Dated plan', 'Saved context');
  const saveDraft = (waves: { name: string; taskIds: string[]; startsOn?: string; endsOn?: string }[]) =>
    app.saveTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedRevision: null, plan: { optionKey: 'yes', waves, unassignedTaskIds: [], dependencies: [] } });
  return { app, project, tasks, poll, saveDraft };
}

describe('wave dates', () => {
  beforeAll(() => vi.stubGlobal('React', React));

  it('carries the dates into the published plan and shows them next to each wave on the roadmap', async () => {
    const { app, project, tasks, poll, saveDraft } = await fixture();
    const saved = await saveDraft([
      { name: 'Wave 1', taskIds: [tasks[0]!.id], startsOn: '2026-12-23', endsOn: '2027-01-05' },
      { name: 'Wave 2', taskIds: [tasks[1]!.id] },
    ]);
    const publication = await app.submitTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedDraftRevision: saved.revision });
    await app.reviewTaskPublication('owner', publication.id);
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, 'yes');

    const { plans } = await app.listPublishedTaskPlanHeaders(project.slug, null);
    expect(plans).toHaveLength(1);
    const [dated, undated] = plans[0]!.waves;
    expect(dated).toMatchObject({ name: 'Wave 1', startsOn: '2026-12-23', endsOn: '2027-01-05' });
    expect(undated).not.toHaveProperty('startsOn');
    expect(undated).not.toHaveProperty('endsOn');

    const html = renderToStaticMarkup(createElement(HumanRoadmap, { roadmap: null, available: new Set<string>(), plans: [{ header: plans[0]!, quests: [] }], projectSlug: project.slug })).replace(/<!-- -->/g, '');
    expect(html).toContain('Wave 1');
    expect(html).toMatch(/Wave 1 <span[^>]*>· Dec 23, 2026 – Jan 5, 2027 · 0 of 1 done<\/span>/);
    // A wave without dates renders exactly as before: its name, then its progress.
    expect(html).toMatch(/Wave 2 <span[^>]*>· 0 of 1 done<\/span>/);
  });

  it('labels a range, an open start or end, and nothing when no date is saved', () => {
    expect(waveDateRange({ startsOn: '2027-01-06', endsOn: '2027-01-19' })).toBe('Jan 6 – Jan 19, 2027');
    expect(waveDateRange({ startsOn: '2026-12-23', endsOn: '2027-01-05' })).toBe('Dec 23, 2026 – Jan 5, 2027');
    expect(waveDateRange({ startsOn: '2027-01-06' })).toBe('From Jan 6, 2027');
    expect(waveDateRange({ endsOn: '2027-01-19' })).toBe('Until Jan 19, 2027');
    expect(waveDateRange({})).toBeNull();
  });
});
