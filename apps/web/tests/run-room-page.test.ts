import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import RunPage from '../app/p/[projectSlug]/runs/[runId]/page';

const mocks = vi.hoisted(() => ({ getScopedRunView: vi.fn() }));
vi.mock('../lib/actor', () => ({ currentActor: async () => null }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks }));
vi.mock('../app/p/[projectSlug]/runs/[runId]/actions', () => ({ cancelRun: async () => undefined }));

const project = { id: 'prj_1', slug: 'neon-colony', name: 'Neon Colony' };
const run = { id: 'run_1', status: 'RUNNING', branch: 'tanduna/flora', projectId: 'prj_1', runnerId: 'r', pullRequestId: null, taskId: 'tsk_1' };
const task = { id: 'tsk_1', title: 'Implement flora tick', status: 'IN_PROGRESS' };
const events = [
  { id: 'e1', seq: 1, type: 'checkpoint', body: 'Saved flora state' },
  { id: 'e2', seq: 2, type: 'tests', body: 'pnpm test passed' },
];
const page = async (tab?: string | string[]) =>
  renderToStaticMarkup(
    await RunPage({
      params: Promise.resolve({ projectSlug: 'neon-colony', runId: 'run_1' }),
      searchParams: Promise.resolve(tab ? { tab } : {}),
    }),
  );

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  mocks.getScopedRunView.mockReset().mockResolvedValue({ project, run, events, pull: null, task, canCancel: true });
});

it('puts the run under its project and task, with status, branch and cancel', async () => {
  const out = await page();
  expect(out).toContain('href="/p/neon-colony"');
  expect(out).toContain('href="/p/neon-colony/tasks/tsk_1"');
  expect(out).toContain('>Running<');
  expect(out).toContain('tanduna/flora');
  expect(out).toContain('Cancel run');
  expect(out).toContain('Saved flora state');
  expect(out).toContain('pnpm test passed');
  // Event bodies are logs and test output: shown whole, never clamped to one row line.
  expect(out).not.toMatch(/td-row-sub[^>]*>pnpm test passed/);
});

it('falls back to the activity view for a repeated or unknown tab', async () => {
  for (const tab of [['logs', 'tests'], 'nope']) {
    const out = await page(tab);
    expect(out).toContain('Saved flora state');
    expect(out).toContain('pnpm test passed');
  }
});

it('marks the current view and filters events by it', async () => {
  const out = await page('checkpoints');
  expect(out).toMatch(/aria-current="true"[^>]*>Checkpoints|href="[^"]*tab=checkpoints"[^>]*aria-current="true"/);
  expect(out).toContain('Saved flora state');
  expect(out).not.toContain('pnpm test passed');
});

it('says when a view has no events and hides cancel on a finished run', async () => {
  mocks.getScopedRunView.mockResolvedValue({ project, run: { ...run, status: 'COMPLETED' }, events: [], pull: null, task: null, canCancel: true });
  const out = await page('logs');
  expect(out).toContain('No logs events yet.');
  expect(out).not.toContain('Cancel run');
  expect(out).not.toContain('/tasks/');
});
