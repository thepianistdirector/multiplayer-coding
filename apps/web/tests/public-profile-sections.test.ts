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
  mocks.getPublicQuestRecords.mockResolvedValueOnce([
    { taskId: 'tsk_abcdef12', questTitle: 'Parser fix', projectSlug: 'neon', projectName: 'Neon', pullNumber: 42, htmlUrl: 'https://github.com/o/r/pull/42', mergedAt: 1, recordedAt: 0 },
  ]);
  const shown = await render();
  expect(shown).toContain('href="/projects/neon/tasks/tsk_abcdef12"');
  expect(shown).toContain('href="https://github.com/o/r/pull/42"');
  expect(shown).toContain('Merged · Gauntlet passed · PR #<!-- -->42');
  expect(mocks.getPublicQuestRecords).toHaveBeenLastCalledWith('alice');
});
