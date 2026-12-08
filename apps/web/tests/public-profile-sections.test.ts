import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import ProfilePage from '../app/u/[username]/page';

const mocks = vi.hoisted(() => ({ getPublicProfile: vi.fn(), currentActor: vi.fn() }));
vi.mock('../lib/actor', () => ({ currentActor: mocks.currentActor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => ({ getPublicProfile: mocks.getPublicProfile }) }));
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
