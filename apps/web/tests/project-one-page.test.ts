import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppContract, Project, ProjectRoadmap, PublishedTaskPlanHeader, TaskSummary } from '@multiplayer/server';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';
import PublicProjectPage from '../app/projects/[projectSlug]/page';
import { CampaignProject } from '../components/tanduna/CampaignProject';
import { loadHumanRoadmap } from '../lib/human-roadmap';

// A project is one page: what it is, where it is going, and what is open.
const env = vi.hoisted(() => ({ app: null as unknown as AppContract }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => env.app, saveApp: vi.fn() }));
vi.mock('../lib/actor', () => ({ currentActor: async () => null, requireActor: async () => null }));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const saved: ProjectRoadmap = {
  vision: 'Every family can repair its own tools.',
  horizons: [{ label: '5 years', summary: 'A repair commons in every town.', goals: ['1,000 towns'] }],
  quarters: [{ label: 'Q1', status: 'now', theme: 'First repair kit', summary: '', goals: [] }],
};
const counts = (total: number) => ({ total, done: 0, active: 0, blocked: 0, cancelled: 0 });
const header: PublishedTaskPlanHeader = {
  id: 'tpub_1', projectId: 'prj', proposalId: 'prop', optionKey: 'yes', publishedAt: 1, title: 'Quarter plan', schemaVersion: 3,
  taskCount: 1, progress: counts(1), unassignedProgress: counts(0),
  waves: [{ id: 'w1', name: 'Wave 1', progress: counts(1) }],
};
const project = {
  id: 'prj', slug: 'fixture', name: 'Fixture', tagline: 'A saved tagline', category: '', kind: 'OPEN_SOURCE',
  visibility: 'PUBLIC', status: 'ACTIVE', licenseSpdx: 'MIT', descriptionMarkdown: 'A saved story.',
} as unknown as Project;
const task = (id: string, title: string) =>
  ({ id, projectId: 'prj', title, status: 'READY', revision: 1, acceptanceCriteria: ['one'], claim: null, publication: null }) as unknown as TaskSummary;
const render = (extra: Pick<Parameters<typeof CampaignProject>[0], 'roadmap' | 'plans' | 'publishedProgress' | 'repository' | 'asOf'>) =>
  renderToStaticMarkup(
    createElement(CampaignProject, {
      project,
      availableTaskIds: [],
      tasks: [task('waved', 'Waved quest'), task('loose', 'Loose quest')],
      members: [],
      storySections: null,
      membershipLabel: null,
      joinHint: null,
      actions: null,
      ...extra,
    }),
  );

it('explains linked pull activity separately from completed tasks and the entire repository', () => {
  const html = render({
    roadmap: null, plans: [], asOf: Date.UTC(2026, 0, 3, 12),
    repository: { fullName: 'team/demo', htmlUrl: 'https://github.com/team/demo', licenseSpdx: 'MIT' },
    publishedProgress: {
      progress: counts(5), waves: { total: 0, done: 0 }, originalTaskCount: null,
      linkedPulls: {
        total: 7, open: 4, drafts: 1, merged: 2, closed: 1, authors: 3, unknownAuthors: 1, openPassed: 2,
        openBounced: 0, reviewable: 1, oldestPass: Date.UTC(2026, 0, 3, 10), ciPassed: 3, quests: 4,
      },
    },
  });
  expect(html).toContain('id="linked-pull-requests"');
  expect(html).toContain('7 linked PRs');
  expect(html).toContain('4 quests');
  expect(html).toContain('1 draft');
  expect(html).toContain('2 merged');
  expect(html).toContain('1 closed without merge');
  expect(html).toContain('3 GitHub authors');
  expect(html).toContain('1 awaiting review');
  // On hydration a different client clock must not change the waiting label.
  expect(html).toContain('2 hours');
  expect(html).toContain('3 PRs with a reported CI pass');
  expect(html).toContain('href="https://github.com/team/demo/pulls"');
  expect(html).toContain('0 of 5 quests');
  expect(html).not.toContain('2 quests completed');
});

it('reads top to bottom: the story, where the project is going, its waves, then the other open quests', () => {
  const html = render({
    roadmap: saved,
    plans: [{ header, quests: [{ taskId: 'waved', waveId: 'w1', title: 'Waved quest', goal: 'Goal.', status: 'READY' }] }],
  });
  const at = ['A saved story.', 'Every family can repair its own tools.', 'First repair kit', 'Waved quest', 'Other open quests', 'Loose quest']
    .map((text) => html.indexOf(text));
  expect(at).not.toContain(-1);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  // A quest listed in its wave is not listed a second time.
  expect(html.match(/href="\/projects\/fixture\/quests\/waved"/g)).toHaveLength(1);
});

it('keeps the same waiting label in the roadmap and outside a wave, with direct routes to long sections', () => {
  const html = render({
    roadmap: saved,
    plans: [{ header, quests: [{ taskId: 'waved', waveId: 'w1', title: 'Waved quest', goal: 'Goal.', status: 'READY' }] }],
  });
  expect(html.match(/>Waiting<\/span>/g)).toHaveLength(2);
  expect(html).not.toContain('>Ready</span>');
  expect(html).toContain('href="#roadmap-waves"');
  expect(html).toContain('href="#roadmap-quarters"');
  expect(html).toContain('href="#project-details"');
  const bare = render({ roadmap: null, plans: [] });
  expect(bare).not.toContain('href="#roadmap-waves"');
  expect(bare).not.toContain('href="#roadmap-quarters"');
});

it('says nothing about a roadmap or waves the project does not have', () => {
  const html = render({ roadmap: null, plans: [] });
  expect(html).not.toContain('long-term roadmap');
  expect(html).not.toContain('Next waves');
  expect(html).toContain('Open quests');
  expect(html).not.toContain('Other open quests');
  expect(html).toContain('Loose quest');
});

it('puts the saved roadmap on the project page', async () => {
  const app = await createTestApp();
  env.app = app;
  await app.createSeedUser({ id: 'owner', email: 'owner@fixture.invalid', username: 'owner_fixture', displayName: 'Owner', password: 'Synthetic-only-12345' });
  await app.createSeedProject('owner', { slug: 'demo', name: 'Demo', tagline: 'Fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  await app.updateProjectRoadmap('owner', 'demo', { expectedUpdatedAt: null, roadmap: saved });
  const page = await PublicProjectPage({ params: Promise.resolve({ projectSlug: 'demo' }) });
  expect(page.props.campaign.roadmap).toEqual(saved);
  expect(page.props.campaign.plans).toEqual([]);
});

it('lists a published plan’s quests with their live state, and where a moved one went', async () => {
  const getPublishedTaskPlanTaskPage = vi.fn(async () => ({
    tasks: [{ task: { taskId: 't1', waveId: 'w1', fields: { title: 'Reviewed title', goal: 'Goal.' } } }],
    currentTasks: [{ taskId: 't1', status: 'CLAIMED', editedTitle: 'New title', movedTo: { proposalId: 'p2', title: 'Next plan' } }],
  }));
  const app = {
    getProjectRoadmap: async () => ({ roadmap: null, updatedAt: null }),
    listPublishedTaskPlanHeaders: async () => ({ plans: [header], nextCursor: null, reset: false }),
    getPublishedTaskPlanTaskPage,
  } as unknown as AppContract;
  const { plans } = await loadHumanRoadmap(app, 'fixture', null, (read) => read());
  expect(getPublishedTaskPlanTaskPage).toHaveBeenCalledWith('fixture', 'tpub_1', null, { pageSize: 100 });
  expect(plans[0]!.quests).toEqual([
    {
      taskId: 't1', waveId: 'w1', title: 'Reviewed title', goal: 'Goal.', editedTitle: 'New title',
      movedTo: { title: 'Next plan', href: '/projects/fixture#roadmap-waves' }, status: 'CLAIMED',
    },
  ]);
});
