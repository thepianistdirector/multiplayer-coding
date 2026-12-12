import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@multiplayer/server';
import { DiscoveryCampaigns } from '../components/tanduna/DiscoveryCampaigns';
import { SiteFrame } from '../components/tanduna/Frame';
import { currentRepositoryCandidate } from '../components/tanduna/GitHubRepositoryConnection';
import SignInPage from '../app/auth/sign-in/page';
import AppHome from '../app/me/page';

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  inbox: vi.fn(),
  projects: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('../lib/actor', () => ({ currentActor: mocks.actor }));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => ({ inbox: mocks.inbox, listClaimedQuests: async () => [], countReviewQueue: async () => 0 }),
}));
vi.mock('../lib/scoped', () => ({
  listActorProjects: mocks.projects,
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
function discovery() {
  return renderToStaticMarkup(
    createElement(DiscoveryCampaigns, {
      publicProjects: [project],
      otherProjects: [],
      kinds: [],
      categories: [],
      filters: { q: '', kind: '', category: '' },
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
    mocks.inbox.mockResolvedValue([]);
  });

  it('describes supported search fields and links to the project', () => {
    const html = discovery();
    expect(html).toContain('placeholder="Name, tagline or slug"');
    expect(html).not.toContain('Search names, stories');
    expect(html).toContain('href="/projects/project-one"');
  });
  it.each([null, viewer])('keeps the public brand on the landing for viewer %s', (who) => {
    const html = renderToStaticMarkup(
      createElement(SiteFrame, { viewer: who, children: 'Fixture page' }),
    );
    const brand = html.match(/<a[^>]*class="td-brand[^>]*>/)?.[0];
    expect(brand).toContain('href="/"');
    // Signed in, the top bar is the way back to your own work.
    if (who) expect(html).toContain('href="/me"');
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
  it('opens saved inbox destinations from Home and distinguishes alerts with the same title', async () => {
    const notice = (id: string, targetUrl: string | null, body: string, read = false) =>
      ({ id, title: 'Ready for review', targetUrl, body, read, createdAt: 1, archivedAt: null });
    mocks.inbox.mockResolvedValue([
      notice('passed', '/app/review', 'Review the map change.'),
      notice('merged', '/projects/maps/tasks/tsk_1', 'Check the linked quest.', true),
      notice('remote', 'https://github.com/preview/maps/pull/5', 'Open the GitHub pull request.'),
    ]);
    const html = renderToStaticMarkup(await AppHome());
    const titles = html.match(/<a [^>]*>Ready for review[\s\S]*?<\/a>/g) ?? [];
    expect(titles).toHaveLength(3);
    expect(titles[0]).toContain('href="/app/review"');
    expect(titles[1]).toContain('href="/projects/maps/tasks/tsk_1"');
    expect(titles[2]).toContain('href="https://github.com/preview/maps/pull/5"');
    expect(titles[2]).toContain('rel="noreferrer"');
    expect(titles[2]).toContain('(external link)');
    const descriptions = titles.map((text) => /aria-describedby="([^"]+)"/.exec(text)?.[1]);
    expect(new Set(descriptions).size).toBe(3);
    expect(html).toContain(`id="${descriptions[0]}">Review the map change.`);
    expect(html).toContain(`id="${descriptions[1]}">Check the linked quest.`);
    expect(html).toContain('2 unread');
  });

  it('keeps notifications without a usable destination as text and does not link their body', async () => {
    mocks.inbox.mockResolvedValue([null, '', 'not-a-path', '//external.example/a', 'javascript:void(0)', '/projects/word\\split'].map((targetUrl, i) =>
      ({ id: String(i), title: 'Plain notice', body: 'Try /projects/example', targetUrl, createdAt: i, read: false })));
    const html = renderToStaticMarkup(await AppHome());
    expect(html.match(/Plain notice/g)).toHaveLength(6);
    expect(html).not.toMatch(/<a [^>]*>Plain notice/);
    expect(html).not.toContain('href="/projects/example"');
    expect(html).toContain('6 unread');
  });

  it('shows a broken saved address as text on Home without repairing the target', async () => {
    mocks.inbox.mockResolvedValue(['https:/example.test/review', '/projects/maps%xx'].map((targetUrl, i) =>
      ({ id: String(i), title: 'Missing destination', body: '', targetUrl, createdAt: i, read: false })));
    const html = renderToStaticMarkup(await AppHome());
    expect(html.match(/Missing destination/g)).toHaveLength(2);
    expect(html).not.toMatch(/<a [^>]*>Missing destination/);
  });

  it('leaves Explore to the top bar once you have a project, with no second bar repeating it', async () => {
    mocks.projects.mockResolvedValue([project]);
    const html = renderToStaticMarkup(await AppHome());
    const [, main = ''] = html.split('<main');
    expect(html).not.toContain('class="td-bar"');
    expect(main).not.toMatch(/<a[^>]*href="\/projects"/);
    expect(main).toContain('href="/projects/project-one"');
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
