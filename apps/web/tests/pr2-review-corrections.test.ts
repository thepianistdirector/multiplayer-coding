import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project, ProposalSummary, ScopedProposalView, TaskSummary } from '@multiplayer/server';
import { CampaignCapacityPreview } from '../components/tanduna/CampaignCapacityPreview';
import { CampaignProject } from '../components/tanduna/CampaignProject';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import { PublicProjectPresentation } from '../components/tanduna/PublicProjectPresentation';
import type { LandingCampaign } from '../lib/landing-campaigns';
import type { ProjectMedia } from '../lib/project-media-form';

/*
 * Regressions from the PR #2 review: publication-aware task actions, the saved
 * reference flag on a lone cover, actual open-decision counts, the roadmap plan
 * action, an inline-Markdown excerpt and radio descriptions that exist. Every
 * case renders the real component or page with synthetic saved rows; none reads
 * a provider, the database or the network.
 */

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  searchProjects: vi.fn(),
  getProjectProgress: vi.fn(),
  listProjectMedia: vi.fn().mockResolvedValue([]),
  listProjectTasks: vi.fn(),
  listProjectProposals: vi.fn(),
  loadProjectWorkspace: vi.fn(),
  listProjectReleases: vi.fn(),
  getScopedProposalView: vi.fn(),
  listProjectPulls: vi.fn(),
  getScopedChannel: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn() }),
}));
// The landing opts into request-time rendering; there is no request scope in this test.
vi.mock('next/server', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/server')>()), connection: async () => {} }));
vi.mock('../lib/actor', () => ({ currentActor: mocks.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => ({ searchProjects: mocks.searchProjects, getProjectProgress: mocks.getProjectProgress, listProjectMedia: mocks.listProjectMedia, listPublicQuests: async () => [] }) }));
vi.mock('../lib/scoped', () => ({
  listProjectTasks: mocks.listProjectTasks,
  listProjectProposals: mocks.listProjectProposals,
  loadProjectWorkspace: mocks.loadProjectWorkspace,
  listProjectReleases: mocks.listProjectReleases,
  getScopedProposalView: mocks.getScopedProposalView,
  listProjectPulls: mocks.listProjectPulls,
  getScopedChannel: mocks.getScopedChannel,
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
  proposals: [],
  members: [],
  channels: [],
  storySections: null,
  capacityProposal: null,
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
    openDecisions: 0,
    nextDecision: null,
    nextTasks: [],
    ...overrides,
  };
}

function proposal(id: string, status: string): ProposalSummary {
  return { id, title: `Proposal ${id}`, body: '', status, advisory: null } as unknown as ProposalSummary;
}

const option = {
  id: 'option-1',
  key: 'focused',
  label: 'Focused build',
  explanation: 'Build the smallest coherent slice.',
  estimatedTokens: { min: 50_000, max: 150_000, basis: 'Scoped work breakdown', provenance: 'Proposal author' },
  estimatedDeveloperMinutes: { min: 240, max: 360, basis: 'Scoped work breakdown', provenance: 'Proposal author' },
  risks: ['Scope may change after review.'],
  sortOrder: 0,
};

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
          following: false,
          join: async () => {},
          follow: (async () => ({ status: 'idle', following: false })) as never,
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
          following: false,
          join: async () => {},
          follow: (async () => ({ status: 'idle', following: false })) as never,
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
        presentation: null,
        totals: { projects: 1, tasks: 0, decisions: 0 },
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

  it('counts every open decision on a campaign card instead of at most one', () => {
    const html = renderToStaticMarkup(
      createElement(LandingPresentation, {
        viewer: null,
        campaigns: [
          landingCampaign({ slug: 'lead', name: 'Lead' }),
          landingCampaign({
            slug: 'busy',
            name: 'Busy',
            href: '/projects/busy',
            openDecisions: 2,
            nextDecision: { title: 'Pick a direction', status: 'VOTING', href: '/p/busy/proposals/p-1' },
          }),
          landingCampaign({ slug: 'quiet', name: 'Quiet', href: '/projects/quiet', openDecisions: 0, nextDecision: null }),
        ],
        state: 'example',
        presentation: null,
        totals: { projects: 3, tasks: 0, decisions: 2 },
      }),
    );
    expect(html).toContain('2 open decisions');
    expect(html).not.toContain('1 open decision');
  });

  describe('landing page open decisions from saved proposals', () => {
    const featured = project('vital-rehearsal', 'PUBLIC');
    beforeEach(() => {
      mocks.actor.mockResolvedValue(null);
      mocks.searchProjects.mockResolvedValue([featured]);
      mocks.getProjectProgress.mockResolvedValue({ project: featured, progress: { total: 0, done: 0, active: 0, blocked: 0, cancelled: 0 }, waves: { total: 0, done: 0 }, originalBaseline: null });
      mocks.listProjectTasks.mockResolvedValue({ project: featured, tasks: [] });
      mocks.loadProjectWorkspace.mockResolvedValue({ project: featured, members: [], channels: [] });
      mocks.listProjectReleases.mockResolvedValue({ project: featured, releases: [] });
      mocks.listProjectPulls.mockResolvedValue({ project: featured, pulls: [] });
      mocks.getScopedChannel.mockResolvedValue({ project: featured, messages: [] });
      // Full poll views are unavailable for this fixture (a scoped read for another
      // project is dropped by the page), so decisions must come from the summaries.
      mocks.getScopedProposalView.mockResolvedValue({ project: { slug: 'other' }, proposal: { id: 'x', status: 'VOTING' }, options: [], totalVotes: 0 } as unknown as ScopedProposalView);
    });

    async function renderLanding(proposals: ProposalSummary[]) {
      mocks.listProjectProposals.mockResolvedValue({ project: featured, proposals });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const Page = (await import('../app/page')).default;
        return renderToStaticMarkup(await Page());
      } finally {
        warn.mockRestore();
      }
    }

    it('never labels a closed-only proposal list as an open decision or offers it as the open poll', async () => {
      const html = await renderLanding([proposal('p-closed', 'DECIDED_APPROVED')]);
      expect(html).toContain('vital-rehearsal');
      expect(html).not.toContain('open decision');
      expect(html).not.toContain('<dt>Open decisions</dt>');
      expect(html).not.toContain('Read the open poll');
      expect(html).not.toContain('Next decision');
      expect(html).not.toContain('/p/vital-rehearsal/proposals/p-closed');
    });

    it('counts every DISCUSSION or VOTING proposal and links the next open one', async () => {
      const html = await renderLanding([
        proposal('p-b', 'VOTING'),
        proposal('p-closed', 'DECIDED_REJECTED'),
        proposal('p-a', 'DISCUSSION'),
      ]);
      expect(html).toContain('<dt>Open decisions</dt><dd>2</dd>');
      expect(html).toContain('Next decision');
      expect(html).toContain('href="/p/vital-rehearsal/proposals/p-a"');
      expect(html).toContain('Read the open poll');
      expect(html).not.toContain('/p/vital-rehearsal/proposals/p-closed');
    });
  });

  it('references only existing elements from the capacity option radios', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignCapacityPreview, {
        options: [option, { ...option, id: 'option-2', key: 'wide', label: 'Wide build', sortOrder: 1 }],
        recommendation: null,
      }),
    );
    expect(html).toContain('type="radio"');
    expect(html).not.toContain('capacity-alternatives-help');
    const described = [...html.matchAll(/aria-describedby="([^"]+)"/g)].flatMap((match) => (match[1] ?? '').split(/\s+/));
    expect(described.length).toBeGreaterThan(0);
    for (const id of described) expect(html).toContain(`id="${id}"`);
    // The legend and option labels still name the group.
    expect(html).toContain('Alternatives');
    expect(html).toContain('Wide build');
  });
});
