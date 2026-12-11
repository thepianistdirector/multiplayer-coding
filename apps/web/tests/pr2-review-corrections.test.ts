import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Project, TaskSummary } from '@multiplayer/server';
import { CampaignProject } from '../components/tanduna/CampaignProject';
import { PublicProjectPresentation } from '../components/tanduna/PublicProjectPresentation';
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

describe('PR #2 review corrections', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('offers Take a quest to members only for published or legacy open work, never for unpublished drafts', () => {
    const render = (tasks: TaskSummary[], availableTaskIds: string[] = []) =>
      renderToStaticMarkup(
        createElement(PublicProjectPresentation, {
          campaign: { ...campaignBase, project: project('fixture', 'UNLISTED'), tasks, availableTaskIds },
          viewer: { displayName: 'Member', username: 'member' },
          isMember: true,
          join: async () => {},
        }),
      );
    // Raw BACKLOG/READY statuses are open, but a DRAFT or SUBMITTED publication is not takeable work.
    const unpublished = render([task('t-1', 'BACKLOG', 'DRAFT'), task('t-2', 'READY', 'SUBMITTED')]);
    expect(unpublished).not.toContain('Take a quest');
    // The quest list stays one tab away, drafts included for those who may see them.
    expect(unpublished).toContain('href="/projects/fixture/quests"');
    const published = render([task('t-1', 'BACKLOG', 'DRAFT'), task('t-3', 'READY', 'PUBLISHED')], ['t-3']);
    expect(published).toContain('Take a quest');
    expect(published).toContain('href="/projects/fixture/quests?available=1"');
    const heldUp = render([task('t-9', 'READY', 'PUBLISHED')]);
    expect(heldUp).not.toContain('Take a quest');
    expect(heldUp).toContain('Browse quests');
    expect(published).toContain('href="/projects/fixture/quests"');
    const legacy = render([task('t-4', 'BACKLOG', 'LEGACY_UNREVIEWED')], ['t-4']);
    expect(legacy).toContain('Take a quest');
    const closed = render([task('t-5', 'DONE', 'PUBLISHED'), task('t-6', 'CANCELLED', null)]);
    expect(closed).not.toContain('Take a quest');
  });

  it('shows a maintainer with nothing open how to publish a quest', () => {
    const render = (canManage: boolean, tasks: TaskSummary[]) =>
      renderToStaticMarkup(
        createElement(PublicProjectPresentation, {
          campaign: { ...campaignBase, project: project('fixture', 'UNLISTED'), tasks },
          viewer: { displayName: 'Member', username: 'member' },
          isMember: true,
          canManage,
          join: async () => {},
        }),
      );
    const publish = /href="\/projects\/fixture\/quests\/new"[^>]*>Publish a quest</;
    expect(render(true, [])).toMatch(publish);
    expect(render(false, [])).not.toMatch(publish);
    expect(render(true, [task('t-3', 'READY', 'PUBLISHED')])).not.toMatch(publish);
  });

  it('retains the same Roadmap destination before and after joining', () => {
    for (const [viewer, isMember] of [[null, false], [{ displayName: 'Visitor', username: 'visitor' }, false], [{ displayName: 'Member', username: 'member' }, true]] as const) {
      const html = renderToStaticMarkup(
        createElement(PublicProjectPresentation, {
          campaign: { ...campaignBase, project: project('fixture', 'UNLISTED'), tasks: [task('t-1', 'READY', 'PUBLISHED')], availableTaskIds: ['t-1'] },
          viewer,
          isMember,
          join: async () => {},
        }),
      );
      expect(html).toMatch(/href="\/projects\/fixture"[^>]*>Roadmap</);
      expect(html).not.toContain('href="/projects/fixture/roadmap"');
      expect(html).not.toContain('Read the plan');
      expect(html.includes('Join for free')).toBe(!isMember);
      if (!isMember) {
        const hero = html.split('<main')[1]!.split('</header>')[0]!;
        expect(hero).toMatch(/href="\/projects\/fixture\/quests\?available=1"[^>]*>Browse quests</);
        expect(hero.indexOf('Browse quests')).toBeLessThan(hero.indexOf('Join for free'));
      }
      expect(html).not.toContain('aria-label="Breadcrumb"');
      // The distinct task-list links inside the campaign body stay where they were.
      expect(html).toContain('href="/projects/fixture/quests"');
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

  it('renders the story excerpt through the inline Markdown renderer', () => {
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
