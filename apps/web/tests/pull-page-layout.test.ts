import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import PullPage from '../app/p/[projectSlug]/pulls/[repositoryId]/[pullNumber]/page';

const mocks = vi.hoisted(() => ({ getScopedPullView: vi.fn() }));
vi.mock('../lib/actor', () => ({ currentActor: async () => null }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks }));

const project = { id: 'prj_1', slug: 'neon-colony', name: 'Neon Colony' };
const pull = { id: 'pr_1', number: 7, title: 'Flora tick', draft: true, state: 'OPEN', htmlUrl: 'https://github.com/o/r/pull/7' };
const run = { id: 'run_1', status: 'COMPLETED', branch: 'tanduna/flora', projectId: 'prj_1', runnerId: 'r', pullRequestId: 'pr_1', taskId: 't' };
const events = [{ id: 'e1', seq: 1, type: 'tests', body: 'line one\nline two' }];
const page = async (tab?: string | string[]) =>
  renderToStaticMarkup(
    await PullPage({
      params: Promise.resolve({ projectSlug: 'neon-colony', pullNumber: '7' }),
      searchParams: Promise.resolve(tab ? { tab } : {}),
    }),
  );

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  mocks.getScopedPullView.mockReset().mockResolvedValue({ project, pull, run, events, canReview: false });
});

it('puts the pull request under the project trail with its state and GitHub link', async () => {
  const out = await page();
  expect(out).toContain('href="/p/neon-colony/pulls"');
  expect(out).toContain('#7 Flora tick');
  expect(out).toContain('>Open<');
  expect(out).toContain('>Draft<');
  expect(out).toContain('href="https://github.com/o/r/pull/7"');
  expect(out).toContain('href="/p/neon-colony/runs/run_1"');
});

it('shows whole evidence bodies in the evidence view', async () => {
  const out = await page('evidence');
  expect(out).toContain('line one\nline two');
  expect(out).not.toMatch(/td-row-sub[^>]*>line one/);
});

it('falls back to the conversation view for a repeated or unknown tab', async () => {
  for (const tab of [['commits', 'evidence'], 'nope']) {
    expect(await page(tab)).toContain('Review and merge stay on GitHub.');
  }
});
