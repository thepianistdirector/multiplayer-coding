import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project, ScopedProposalView } from '@multiplayer/server';
import { DiscoveryCampaigns } from '../components/tanduna/DiscoveryCampaigns';
import { SiteFrame } from '../components/tanduna/Frame';
import { currentRepositoryCandidate } from '../components/tanduna/GitHubRepositoryConnection';
import SignInPage from '../app/auth/sign-in/page';
import AppHome from '../app/app/page';

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  inbox: vi.fn(),
  projects: vi.fn(),
  runners: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('../lib/actor', () => ({ currentActor: mocks.actor }));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => ({ inbox: mocks.inbox, listActorOrganizations: async () => [],
      listFollowedPublicProjects: async () => [] }),
}));
vi.mock('../lib/scoped', () => ({
  listActorProjects: mocks.projects,
  listPersonalRunners: mocks.runners,
}));
const viewer = {
  id: 'local-person',
  displayName: 'Local Person',
  username: 'local-person',
  usernameClaimedAt: 1,
  isJamHost: false,
};
const project = {
  id: 'project-1',
  slug: 'project-one',
  name: 'Project One',
  tagline: 'Ordinary fixture',
  descriptionMarkdown: 'Ordinary fixture story.',
  kind: 'OPEN_SOURCE',
  visibility: 'PUBLIC',
  category: '',
  licenseSpdx: null,
} as Project;
function discovery(
  estimatedTokens: { min: number; max: number; basis: string; provenance: string } | null,
) {
  const proposal = {
    proposal: { title: 'Help alternatives', status: 'DISCUSSION' },
    options: [
      {
        key: 'help',
        label: 'Help copy',
        estimatedTokens,
        estimatedDeveloperMinutes: { min: 1, max: 2, basis: 'fixture', provenance: 'fixture' },
      },
    ],
  } as unknown as ScopedProposalView;
  return renderToStaticMarkup(
    createElement(DiscoveryCampaigns, {
      publicProjects: [project],
      otherProjects: [],
      featured: { project, proposal },
      kinds: [],
      categories: [],
      filters: { q: '', kind: '', category: '' },
      jams: [],
      viewer: false,
    }),
  );
}

describe('ordinary QA product polish', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => {
    mocks.actor.mockResolvedValue(viewer);
    mocks.projects.mockResolvedValue([]);
    mocks.runners.mockResolvedValue([]);
    mocks.inbox.mockResolvedValue([]);
  });

  it('describes supported search fields and offers reading when only a developer-time estimate exists', () => {
    const html = discovery(null);
    expect(html).toContain('placeholder="Name, tagline or slug"');
    expect(html).not.toContain('Search names, stories');
    expect(html).toContain('Read the open poll');
    expect(html).toContain('href="/projects/project-one#capacity-title"');
    expect(html).toContain('Read the open poll');
  });
  it('offers an interactive capacity preview only for a nonzero token range', () => {
    const range = { min: 0, max: 0, basis: 'Fixture', provenance: 'Fixture' };
    expect(discovery(range)).toContain('Read the open poll');
    expect(discovery({ ...range, max: 100 })).toContain('Read the open poll');
  });
  it.each([null, viewer])('keeps the public brand on the landing for viewer %s', (who) => {
    const html = renderToStaticMarkup(
      createElement(SiteFrame, { viewer: who, children: 'Fixture page' }),
    );
    const brand = html.match(/<a[^>]*class="td-brand[^>]*>/)?.[0];
    expect(brand).toContain('href="/"');
    if (who) expect(html).toContain('Open workspace');
  });
  it('announces confirmed sign-out only on the signed-out destination', async () => {
    mocks.actor.mockResolvedValue(null);
    const html = renderToStaticMarkup(
      await SignInPage({ searchParams: Promise.resolve({ notice: 'signed-out' }) }),
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('You’re signed out.');
    const ordinary = renderToStaticMarkup(
      await SignInPage({ searchParams: Promise.resolve({ notice: 'unknown' }) }),
    );
    expect(ordinary).not.toContain('You’re signed out.');
    mocks.actor.mockResolvedValue(viewer);
    const signedIn = renderToStaticMarkup(
      await SignInPage({ searchParams: Promise.resolve({ notice: 'signed-out' }) }),
    );
    expect(signedIn).not.toContain('You’re signed out.');
    expect(signedIn).toContain('Signed in as Local Person');
  });
  it('excludes archived notifications before both unread counting and preview limiting', async () => {
    const active = Array.from({ length: 7 }, (_, index) => ({
      id: `active-${index}`,
      title: `Active notice ${index}`,
      body: '',
      createdAt: index,
      read: index !== 6,
      archivedAt: null,
    }));
    const archived = Array.from({ length: 8 }, (_, index) => ({
      id: `archived-${index}`,
      title: `Archived notice ${index}`,
      body: '',
      createdAt: 100 + index,
      read: false,
      archivedAt: index,
    }));
    mocks.inbox.mockResolvedValue([...active, ...archived]);
    const html = renderToStaticMarkup(await AppHome());
    expect(html).toContain('1 unread');
    expect(html).not.toContain('Archived notice');
    expect(html).toContain('Active notice 6');
    expect(html).toContain('Active notice 1');
    expect(html).not.toContain('Active notice 0');
  });
  it('offers Explore once in the location bar instead of repeating it in every group header', async () => {
    mocks.projects.mockResolvedValue([project]);
    const html = renderToStaticMarkup(await AppHome());
    const explore = (part: string) => part.match(/<a[^>]*href="\/explore"/g)?.length ?? 0;
    const [beforeMain, main = ''] = html.split('<main');
    // The location bar offers it once; inside the page only the empty followed-projects state does.
    expect(explore(beforeMain!.slice(beforeMain!.lastIndexOf('class="td-bar"')))).toBe(1);
    expect(explore(main)).toBe(1);
    expect(main).not.toMatch(/<div class="td-group-head">(?:(?!<\/div>)[\s\S])*href="\/explore"/);
  });
  it('renders an empty active inbox when all saved notifications are archived', async () => {
    mocks.inbox.mockResolvedValue([
      {
        id: 'archived',
        title: 'Archived only',
        body: '',
        createdAt: 1,
        read: false,
        archivedAt: 0,
      },
    ]);
    const html = renderToStaticMarkup(await AppHome());
    expect(html).toContain('nothing unread');
    expect(html).toContain('Nothing in your inbox.');
    expect(html).not.toContain('Archived only');
  });
  it('drops missing and expired repository choices while preserving a still-current selection', () => {
    const a = { id: 'a', fullName: 'owner/a', expiresAt: 100 };
    const b = { id: 'b', fullName: 'owner/b', expiresAt: 200 };
    expect(currentRepositoryCandidate([a, b], 'a', 50)).toEqual(a);
    expect(currentRepositoryCandidate([b], 'a', 50)).toBeNull();
    expect(currentRepositoryCandidate([a, b], 'a', 100)).toBeNull();
    expect(currentRepositoryCandidate([a, b], 'b', 100)).toEqual(b);
    expect(currentRepositoryCandidate([a, { ...b, expiresAt: NaN }], 'b', 100)).toBeNull();
  });
});
