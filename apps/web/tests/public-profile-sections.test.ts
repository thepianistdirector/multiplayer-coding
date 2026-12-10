import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import ProfilePage from '../app/u/[username]/page';

const mocks = vi.hoisted(() => ({ getPublicProfile: vi.fn(), getPublicQuestRecords: vi.fn(async () => []), currentActor: vi.fn() }));
vi.mock('../lib/actor', () => ({ currentActor: mocks.currentActor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => ({ getPublicProfile: mocks.getPublicProfile, getPublicQuestRecords: mocks.getPublicQuestRecords }) }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/u/alice',
}));

const profile = { username: 'alice', displayName: 'Alice', bio: '', skills: [], links: [], projects: [] };
const merged = (pullNumber: number, projectSlug: string, projectName: string) => ({
  taskId: `tsk_${pullNumber}`, questTitle: `Quest ${pullNumber}`, projectSlug, projectName, pullNumber,
  htmlUrl: `https://github.com/o/r/pull/${pullNumber}`, mergedAt: Date.UTC(2026, 11, 8, 12), recordedAt: 0,
});
const render = async () =>
  renderToStaticMarkup(await ProfilePage({ params: Promise.resolve({ username: 'alice' }), searchParams: Promise.resolve({}) }));
beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

it('shows Skills and Links to visitors only when the person filled them in', async () => {
  mocks.currentActor.mockResolvedValue(null);
  mocks.getPublicProfile.mockResolvedValue(profile);
  const empty = await render();
  expect(empty).not.toContain('id="skills-title"');
  expect(empty).not.toContain('id="links-title"');
  expect(empty).toContain('id="public-projects-title"');
  mocks.getPublicProfile.mockResolvedValue({
    ...profile,
    skills: [{ id: 'skl_1', name: 'TypeScript' }],
    links: [{ id: 'lnk_1', label: 'Site', url: 'https://example.com' }],
  });
  const filled = await render();
  expect(filled).toContain('id="skills-title"');
  expect(filled).toContain('TypeScript');
  expect(filled).toContain('id="links-title"');
});

it('leaves out the bio the account started with, under either name or the former product name', async () => {
  mocks.currentActor.mockResolvedValue(null);
  for (const bio of ['Alice on Tanduna', 'alice on Tanduna', 'Alice on MULTIPLAYER']) {
    mocks.getPublicProfile.mockResolvedValue({ ...profile, bio });
    expect(await render()).not.toContain(bio);
  }
  mocks.getPublicProfile.mockResolvedValue({ ...profile, bio: 'Builds agents on Tanduna' });
  expect(await render()).toContain('Builds agents on Tanduna');
});

it('shows the Record to every visitor, and the empty Record only on your own profile', async () => {
  mocks.getPublicProfile.mockResolvedValue(profile);
  mocks.currentActor.mockResolvedValue(null);
  mocks.getPublicQuestRecords.mockResolvedValueOnce([]);
  expect(await render()).not.toContain('id="record-title"');
  mocks.currentActor.mockResolvedValue({ id: 'usr_alice', username: 'alice', displayName: 'Alice' });
  mocks.getPublicQuestRecords.mockResolvedValueOnce([]);
  const own = await render();
  expect(own).toContain('id="record-title"');
  expect(own).toContain('No merged quests yet.');
  mocks.currentActor.mockResolvedValue(null);
  mocks.getPublicQuestRecords.mockResolvedValueOnce([merged(42, 'neon', 'Neon')]);
  const shown = await render();
  expect(shown).toContain('href="/projects/neon/quests/tsk_42"');
  expect(shown).toContain('href="https://github.com/o/r/pull/42"');
  expect(shown).toContain('Neon · Dec 8, 2026');
  expect(shown).toContain('Gauntlet passed · PR #42');
  expect(shown).toContain('1 quest merged in 1 project');
  expect(mocks.getPublicQuestRecords).toHaveBeenLastCalledWith('alice');
});

it('counts quests, not pull requests, and states no total once the list is cut off', async () => {
  mocks.currentActor.mockResolvedValue(null);
  mocks.getPublicProfile.mockResolvedValue(profile);
  mocks.getPublicQuestRecords.mockResolvedValueOnce([merged(42, 'neon', 'Neon'), { ...merged(43, 'neon', 'Neon'), taskId: 'tsk_42' }]);
  expect(await render()).toContain('1 quest merged in 1 project');
  mocks.getPublicQuestRecords.mockResolvedValueOnce(Array.from({ length: 50 }, (_, index) => merged(index + 1, 'neon', 'Neon')));
  expect(await render()).not.toMatch(/merged in \d|Latest 50/);
});

it('opens with the record: how much was merged, then one stamp per quest, before skills', async () => {
  mocks.currentActor.mockResolvedValue(null);
  mocks.getPublicProfile.mockResolvedValue({ ...profile, skills: [{ id: 'skl_1', name: 'TypeScript' }] });
  mocks.getPublicQuestRecords.mockResolvedValueOnce([merged(42, 'neon', 'Neon'), merged(43, 'neon', 'Neon'), merged(7, 'pixel', 'Pixel')]);
  const shown = await render();
  expect(shown).toContain('3 quests merged in 2 projects');
  expect(shown.match(/data-stamp="merged"/g)).toHaveLength(3);
  expect(shown.indexOf('id="record-title"')).toBeLessThan(shown.indexOf('id="skills-title"'));
});
