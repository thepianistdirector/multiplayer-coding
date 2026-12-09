import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp, type User } from '@multiplayer/server';
import { registerTaskPublicationPersistence } from '../../../packages/server/src/task-publication-file-persistence';
import type { TaskPublicationReviewAdapter } from '../../../packages/server/src/task-publication-review';
import { preparePublicationReadFixture } from '../../../packages/server/tests/helpers/publication-read-fixture';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';
import { HumanRoadmap } from '../components/tanduna/HumanRoadmap';
import { waveDateRange } from '../components/tanduna/wave-dates';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';

// TD-107: waves carry optional start and end days instead of packing dates into the name.
// createTestApp runs on the file store, and on Postgres when TEST_PG=1.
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
  const app = await createTestApp();
  await app.createSeedUser({ id: 'owner', email: 'owner@waves.test', username: 'waves_owner', displayName: 'Owner', password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'Dated waves', slug: 'dated-waves', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  Object.assign(app.adapters, { taskPublicationReview: reviewer });
  if (app instanceof MultiplayerApp) registerTaskPublicationPersistence(app, async () => {});
  const tasks = [await app.createTask('owner', project.id, fields('Lay the ground')), await app.createTask('owner', project.id, fields('Build on it'))];
  await preparePublicationReadFixture(app, { id: project.id }, tasks);
  const poll = await app.createProposal('owner', project.id, 'Dated plan', 'Saved context');
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp: vi.fn(async () => {}), resolveActor: async () => ({ id: 'owner' }) as User });
  const saveDraft = async (plan: object, expectedDraftRevision: number | null = null) => {
    const response = await POST(new Request('https://tanduna.test/api/mcp', {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'waves', method: 'tools/call', params: { name: 'tanduna.task_plans.save_draft', arguments: { projectSlug: project.slug, proposalId: poll.id, expectedRevision: expectedDraftRevision, plan } } }),
    }));
    return (await response.json()).result as { isError: boolean; content: { text: string }[]; structuredContent: { draft: { revision: number; plan: { waves: Record<string, unknown>[] } } } };
  };
  const plan = (waves: object[]) => ({ optionKey: 'yes', waves, unassignedTaskIds: [], dependencies: [] });
  return { app, project, tasks, poll, saveDraft, plan };
}

describe('wave dates', () => {
  beforeAll(() => vi.stubGlobal('React', React));

  it('save_draft accepts optional wave dates and refuses impossible ones', async () => {
    const { tasks, saveDraft, plan } = await fixture();
    for (const bad of [{ startsOn: '2027-02-30' }, { startsOn: '2027-01-19', endsOn: '2027-01-06' }, { endsOn: 'Jan 19' }]) {
      const refused = await saveDraft(plan([{ name: 'Wave 1', taskIds: [tasks[0]!.id, tasks[1]!.id], ...bad }]));
      expect(refused.isError, JSON.stringify(bad)).toBe(true);
    }
    const saved = await saveDraft(plan([
      { name: 'Wave 1', taskIds: [tasks[0]!.id], startsOn: '2026-12-23', endsOn: '2027-01-05' },
      { name: 'Wave 2', taskIds: [tasks[1]!.id], startsOn: null, endsOn: null },
    ]));
    expect(saved.isError).toBe(false);
    const [first, second] = saved.structuredContent.draft.plan.waves;
    expect(first).toMatchObject({ name: 'Wave 1', startsOn: '2026-12-23', endsOn: '2027-01-05' });
    expect(Object.keys(second!).sort()).toEqual(['id', 'name', 'taskIds']);
  });

  it('carries the dates into the published plan and shows them next to each wave on the roadmap', async () => {
    const { app, project, tasks, poll, saveDraft, plan } = await fixture();
    const saved = await saveDraft(plan([
      { name: 'Wave 1', taskIds: [tasks[0]!.id], startsOn: '2026-12-23', endsOn: '2027-01-05' },
      { name: 'Wave 2', taskIds: [tasks[1]!.id] },
    ]));
    const publication = await app.submitTaskPublicationDraft('owner', project.id, { proposalId: poll.id, expectedDraftRevision: saved.structuredContent.draft.revision });
    await app.reviewTaskPublication('owner', publication.id);
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, 'yes');

    const { plans } = await app.listPublishedTaskPlanHeaders(project.slug, null);
    expect(plans).toHaveLength(1);
    const [dated, undated] = plans[0]!.waves;
    expect(dated).toMatchObject({ name: 'Wave 1', startsOn: '2026-12-23', endsOn: '2027-01-05' });
    expect(undated).not.toHaveProperty('startsOn');
    expect(undated).not.toHaveProperty('endsOn');

    const html = renderToStaticMarkup(createElement(HumanRoadmap, { roadmap: null, plans: [{ header: plans[0]!, quests: [] }], projectSlug: project.slug })).replace(/<!-- -->/g, '');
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
