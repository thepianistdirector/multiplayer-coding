import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Project, TaskSummary } from '@multiplayer/server';
import { CampaignProject } from '../components/tanduna/CampaignProject';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import { PublicProjectPresentation } from '../components/tanduna/PublicProjectPresentation';
import type { LandingCampaign } from '../lib/landing-campaigns';
import type { ProjectMedia } from '../lib/project-media-form';

/*
 * Regressions from the PR #2 review: publication-aware task actions, the saved
 * reference flag on a lone cover, the roadmap plan action and an inline-Markdown
 * excerpt. Every case renders the real component with synthetic saved rows; none
 * reads a provider, the database or the network.
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn() }),
}));

function project(slug: string, visibility: 'PUBLIC' | 'UNLISTED' = 'PUBLIC', descriptionMarkdown = `A story about ${slug}.`): Project {
  return {
    id: `id-${slug}`,
    slug,
    name: slug.replace(/-/g, ' '),
    tagline: `${slug} tagline`,
    category: '',
    descriptionMarkdown,
    kind: 'OPEN_SOURCE',
    visibility,
    licenseSpdx: 'MIT',
    status: 'ACTIVE',
  } as unknown as Project;
}

const publicationBase = {
  publicationId: 'pub-1',
  reviewStatus: 'PENDING' as const,
  reviewEvidenceKind: null,
  snapshotHash: 'hash',
  roadmapPosition: 1,
  dependsOnTaskIds: [] as string[],
};

function task(id: string, status: string, state: 'DRAFT' | 'SUBMITTED' | 'PUBLISHED' | 'LEGACY_UNREVIEWED' | null): TaskSummary {
  return {
    id,
    projectId: 'id-fixture',
    title: `Task ${id}`,
    status,
    revision: 1,
    acceptanceCriteria: [],
    claim: null,
    publication: state ? { ...publicationBase, state } : null,
  } as unknown as TaskSummary;
}

function cover(overrides: Partial<ProjectMedia>): ProjectMedia {
  return {
    id: 'media-1',
    altText: 'Saved design',
    caption: '',
    isReference: false,
    contentType: 'image/png',
    byteSize: 1024,
    position: 0,
    projectId: 'id-fixture',
    createdAt: 0,
    expiresAt: null,
    ...overrides,
  };
}

const campaignBase = {
  repository: null,
  releases: [],
  members: [],
  channels: [],
  storySections: null,
  membershipLabel: null,
  joinHint: null,
};

function landingCampaign(overrides: Partial<LandingCampaign>): LandingCampaign {
  return {
    slug: 'fixture',
    name: 'Fixture',
    tagline: 'Fixture tagline',
    owner: null,
    state: 'example',
    category: '',
    href: '/projects/fixture',
    tasksHref: '/p/fixture/tasks',
    excerpt: '',
    plan: { done: 0, active: 0, open: 0, total: 0 },
    members: 1,
    releases: 0,
    nextTasks: [],
    ...overrides,
  };
}

describe('PR #2 review corrections', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('offers Take a quest to members only for published or legacy open work, never for unpublished drafts', () => {
    const render = (tasks: TaskSummary[]) =>
      renderToStaticMarkup(
        createElement(PublicProjectPresentation, {
          campaign: { ...campaignBase, project: project('fixture', 'UNLISTED'), tasks },
          viewer: { displayName: 'Member', username: 'member' },
          isMember: true,
          join: async () => {},
        }),
      );
    // Raw BACKLOG/READY statuses are open, but a DRAFT or SUBMITTED publication is not takeable work.
    const unpublished = render([task('t-1', 'BACKLOG', 'DRAFT'), task('t-2', 'READY', 'SUBMITTED')]);
    expect(unpublished).not.toContain('Take a quest');
    expect(unpublished).toContain('Open workspace');
    const published = render([task('t-1', 'BACKLOG', 'DRAFT'), task('t-3', 'READY', 'PUBLISHED')]);
    expect(published).toContain('Take a quest');
    expect(published).toContain('href="/p/fixture/tasks"');
    const legacy = render([task('t-4', 'BACKLOG', 'LEGACY_UNREVIEWED')]);
    expect(legacy).toContain('Take a quest');
    const closed = render([task('t-5', 'DONE', 'PUBLISHED'), task('t-6', 'CANCELLED', null)]);
    expect(closed).not.toContain('Take a quest');
  });

  it('retains the same Roadmap destination before and after joining', () => {
    for (const [viewer, isMember] of [[null, false], [{ displayName: 'Visitor', username: 'visitor' }, false], [{ displayName: 'Member', username: 'member' }, true]] as const) {
      const html = renderToStaticMarkup(
        createElement(PublicProjectPresentation, {
          campaign: { ...campaignBase, project: project('fixture', 'UNLISTED'), tasks: [task('t-1', 'READY', 'PUBLISHED')] },
          viewer,
          isMember,
          join: async () => {},
        }),
      );
      expect(html).toContain('href="/projects/fixture/roadmap"');
      expect(html).toMatch(/href="\/projects\/fixture\/roadmap"[^>]*>Roadmap</);
      expect(html).not.toContain('Read the plan');
      expect(html.match(/href="\/projects\/fixture\/roadmap"/g)).toHaveLength(1);
      expect(html).toContain(isMember ? 'Open workspace' : 'Join for free');
      // The distinct task-list links inside the campaign body stay where they were.
      expect(html).toContain('href="/p/fixture/tasks"');
    }
  });

  it('keeps the saved reference flag visible on a lone uploaded cover, even with an empty caption', () => {
    const render = (image: ProjectMedia) =>
      renderToStaticMarkup(
        createElement(CampaignProject, { ...campaignBase, project: project('fixture'), tasks: [], images: [image], actions: null }),
      );
    const reference = render(cover({ isReference: true, caption: '' }));
    expect(reference).toContain('alt="Saved design"');
    expect(reference).toMatch(/>Reference</);
    expect(reference).not.toContain('Concept art');

    const captioned = render(cover({ isReference: true, caption: 'Early sketch of the timeline' }));
    expect(captioned).toMatch(/>Reference</);
    expect(captioned).toContain('Early sketch of the timeline');

    const plain = render(cover({ isReference: false, caption: '' }));
    expect(plain).toContain('alt="Saved design"');
    expect(plain).not.toMatch(/>Reference</);
    const captionOnly = render(cover({ isReference: false, caption: 'Just a caption' }));
    expect(captionOnly).toContain('Just a caption');
    expect(captionOnly).not.toMatch(/>Reference</);
  });

  it('renders the landing excerpt through the inline Markdown renderer', () => {
    const html = renderToStaticMarkup(
      createElement(LandingPresentation, {
        viewer: null,
        campaigns: [landingCampaign({ excerpt: 'Read [the setup](https://example.test/setup) and `AGPL-3.0`.' })],
        state: 'example',
        totals: { projects: 1, quests: null },
      }),
    );
    expect(html).toContain('href="https://example.test/setup"');
    expect(html).toMatch(/<code[^>]*>AGPL-3\.0<\/code>/);
    expect(html).not.toContain('](https://example.test/setup)');
    expect(html).not.toContain('`AGPL-3.0`');
    // The campaign hero shows the same saved first paragraph and renders it the same way.
    const hero = renderToStaticMarkup(
      createElement(CampaignProject, {
        ...campaignBase,
        project: project('fixture', 'PUBLIC', 'Read [the setup](https://example.test/setup) and `AGPL-3.0`.\n\nMore story.'),
        tasks: [],
        actions: null,
      }),
    );
    expect(hero).toContain('href="https://example.test/setup"');
    expect(hero).toMatch(/<code[^>]*>AGPL-3\.0<\/code>/);
    expect(hero).not.toContain('](https://example.test/setup)');
    expect(hero).not.toContain('`AGPL-3.0`');
  });
});
