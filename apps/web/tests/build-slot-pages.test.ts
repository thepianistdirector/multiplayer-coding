import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import BuildsPage from '../app/p/[projectSlug]/builds/page';
import SlotPage from '../app/p/[projectSlug]/builds/[buildSlotId]/page';

const mocks = vi.hoisted(() => ({ listProjectBuildSlots: vi.fn(), getScopedBuildSlotView: vi.fn() }));
vi.mock('../lib/actor', () => ({ currentActor: async () => null }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks }));

const project = { id: 'prj_1', slug: 'neon-colony', name: 'Neon Colony' };
const slot = { id: 'slot_1', title: 'Flora tick', status: 'ACTIVE', taskId: null, projectId: 'prj_1' };
const params = Promise.resolve({ projectSlug: 'neon-colony' });
const slotParams = Promise.resolve({ projectSlug: 'neon-colony', buildSlotId: 'slot_1' });
const html = async (page: Promise<React.ReactElement>) => renderToStaticMarkup(await page);

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  mocks.listProjectBuildSlots.mockReset().mockResolvedValue({ project, slots: [slot], activeCount: 1, max: 5 });
  mocks.getScopedBuildSlotView.mockReset().mockResolvedValue({ project, slot, task: null, runs: [] });
});

it('lists Build Slots under the project trail with their status', async () => {
  const out = await html(BuildsPage({ params }));
  expect(out).toContain('href="/p/neon-colony"');
  expect(out).toContain('1 of 5 active');
  expect(out).toContain('href="/p/neon-colony/builds/slot_1"');
  expect(out).toContain('>Active<');
});

it('says so when the project has no Build Slots', async () => {
  mocks.listProjectBuildSlots.mockResolvedValue({ project, slots: [], activeCount: 0, max: 5 });
  const out = await html(BuildsPage({ params }));
  expect(out).toContain('No Build Slots yet.');
  expect(out).toContain("accepts a runner&#x27;s pledge on a quest");
  expect(out).toMatch(/href="\/p\/neon-colony\/tasks"[^>]*>See quests</);
  expect(out).not.toContain('td-list');
});

it('shows a slot with its trail back to Build Slots and empty task and runs', async () => {
  const out = await html(SlotPage({ params: slotParams }));
  expect(out).toContain('href="/p/neon-colony/builds"');
  expect(out).toContain('No quest bound yet.');
  expect(out).toContain('No runs yet.');
});

it('links the bound task and each run, naming a run without a branch', async () => {
  mocks.getScopedBuildSlotView.mockResolvedValue({
    project,
    slot,
    task: {
      id: 'tsk_1',
      title: 'Implement flora tick',
      status: 'IN_PROGRESS',
      publication: { state: 'DRAFT', publicationId: null, snapshotHash: null, reviewStatus: null, reviewEvidenceKind: null },
    },
    runs: [{ id: 'run_1', status: 'RUNNING', branch: null, projectId: 'prj_1', runnerId: 'r', pullRequestId: null, taskId: 'tsk_1' }],
  });
  const out = await html(SlotPage({ params: slotParams }));
  expect(out).toContain('href="/p/neon-colony/tasks/tsk_1"');
  expect(out).toContain('href="/p/neon-colony/runs/run_1"');
  expect(out).toContain('No branch yet');
  expect(out).toContain('1 run');
  // The bound task shows its work status, so an unpublished draft reads Draft, not In progress.
  expect(out).toContain('>Draft<');
});
