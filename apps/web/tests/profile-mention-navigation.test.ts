import React from 'react';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import ProfilePage from '../app/u/[username]/page';

const mocks = vi.hoisted(() => ({ getPublicProfile: vi.fn(), currentActor: vi.fn() }));
vi.mock('../lib/actor', () => ({ currentActor: mocks.currentActor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => ({ getPublicProfile: mocks.getPublicProfile }) }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));

const profile = { username: 'alice', displayName: 'Original account', bio: '', skills: [], links: [], projects: [] };
const page = (query: { userId?: string | string[] } = {}) => ProfilePage({ params: Promise.resolve({ username: 'alice' }), searchParams: Promise.resolve(query) });
beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  mocks.currentActor.mockReset().mockResolvedValue(null);
  mocks.getPublicProfile.mockReset().mockResolvedValue(profile);
});

it('passes the saved account binding through the ordinary public-profile boundary', async () => {
  expect(await page({ userId: 'original-account' })).toBeTruthy();
  expect(mocks.getPublicProfile).toHaveBeenCalledExactlyOnceWith('alice', 'original-account');
});

it('keeps ordinary username links compatible when no account binding was supplied', async () => {
  expect(await page()).toBeTruthy();
  expect(mocks.getPublicProfile).toHaveBeenCalledExactlyOnceWith('alice');
});

it('never returns the replacement account when a historical mention fails its identity check', async () => {
  mocks.getPublicProfile.mockImplementation(async (_username, expectedUserId) => {
    if (expectedUserId !== undefined && expectedUserId !== 'replacement-account') {
      throw new DomainError('NOT_FOUND', 'User not found');
    }
    return { ...profile, displayName: 'Replacement account' };
  });
  await expect(page({ userId: 'original-account' })).rejects.toThrow('NEXT_NOT_FOUND');
  expect(mocks.getPublicProfile).toHaveBeenCalledExactlyOnceWith('alice', 'original-account');
});

it.each(['', ' ', '\0', 'x'.repeat(301), ['original-account', 'replacement-account']])(
  'does not silently turn malformed account binding %j into an unbound username lookup', async (userId) => {
    await expect(page({ userId })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.getPublicProfile).not.toHaveBeenCalled();
    expect(mocks.currentActor).not.toHaveBeenCalled();
  },
);

it('shows Skills and Links to visitors only when the person filled them in', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const empty = renderToStaticMarkup(await page());
  expect(empty).not.toContain('id="skills-title"');
  expect(empty).not.toContain('id="links-title"');
  expect(empty).toContain('id="public-projects-title"');
  mocks.getPublicProfile.mockResolvedValue({
    ...profile,
    skills: [{ id: 'skl_1', name: 'TypeScript' }],
    links: [{ id: 'lnk_1', label: 'Site', url: 'https://example.com' }],
  });
  const filled = renderToStaticMarkup(await page());
  expect(filled).toContain('id="skills-title"');
  expect(filled).toContain('TypeScript');
  expect(filled).toContain('id="links-title"');
});
