import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Project } from '@multiplayer/server';
import { DiscoveryCampaigns } from '../components/tanduna/DiscoveryCampaigns';
import {
  exploreHref,
  firstParam,
  firstStoryParagraph,
  isPublicProject,
} from '../lib/campaign-discovery';

type ProjectFacts = { kind: string; visibility: string; licenseSpdx: string | null; category?: string };

/** A minimal project record for taxonomy checks. Only fields Explore reads are filled. */
function project(slug: string, facts: ProjectFacts): Project {
  return {
    id: `id-${slug}`,
    slug,
    name: slug.replace(/-/g, ' '),
    tagline: `${slug} tagline`,
    category: facts.category ?? '',
    descriptionMarkdown: `A story about ${slug}.`,
    kind: facts.kind,
    visibility: facts.visibility,
    licenseSpdx: facts.licenseSpdx,
  } as Project;
}

const noFilters = { q: '', kind: '', category: '' };

describe('campaign discovery helpers', () => {
  it('builds stable discovery links and uses only the first query value', () => {
    expect(firstParam(['games', 'science'])).toBe('games');
    expect(exploreHref({ q: 'local memory', kind: 'OPEN_SOURCE', category: 'developer-tools' })).toBe(
      '/projects?q=local+memory&kind=OPEN_SOURCE&category=developer-tools',
    );
    expect(exploreHref({})).toBe('/projects');
  });

  it('lists every public project by visibility alone, independent of kind and declared license', () => {
    const publicProjects = [
      project('a', { kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: 'MIT' }),
      project('b', { kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: null }),
      project('c', { kind: 'COMMUNITY_JAM', visibility: 'PUBLIC', licenseSpdx: null }),
      project('d', { kind: 'PRIVATE_COMMERCIAL', visibility: 'PUBLIC', licenseSpdx: null }),
    ];
    const notPublic = [
      project('e', { kind: 'OPEN_SOURCE', visibility: 'UNLISTED', licenseSpdx: 'MIT' }),
      project('f', { kind: 'OPEN_SOURCE', visibility: 'PRIVATE', licenseSpdx: 'MIT' }),
    ];
    expect(publicProjects.map(isPublicProject)).toEqual([true, true, true, true]);
    expect(notPublic.map(isPublicProject)).toEqual([false, false]);
  });

  describe('rendered public-campaign taxonomy', () => {
    // The focused Vitest transform compiles imported shared children (Icon, Tag,
    // Empty, and the discovery scenes) to classic React.createElement calls, and those
    // read-only files carry no React import of their own. The binding is resolved at
    // render time, so a global scoped to these tests is enough; it is removed afterwards.
    beforeAll(() => {
      vi.stubGlobal('React', React);
    });

    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it('marks a project that has no picture with its initials, not with a drawn imitation of an app', () => {
      const html = renderToStaticMarkup(
        createElement(DiscoveryCampaigns, {
          publicProjects: [project('atlas-desk', { kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: 'MIT' })],
          otherProjects: [],
          kinds: ['OPEN_SOURCE'],
          categories: [],
          filters: noFilters,
          viewer: false,
        }),
      );
      expect(html).toContain('data-cover="initials"');
      expect(html).toContain('>AD</span>');
      expect(html).not.toContain('data-scene');
    });

    it('shows a public project’s own kind and declared license, in preparation, without calling it open source or a campaign', () => {
      const jam = project('summer-jam', {
        kind: 'COMMUNITY_JAM',
        visibility: 'PUBLIC',
        licenseSpdx: null,
        category: 'games',
      });
      const commercial = project('atlas-desk', {
        kind: 'PRIVATE_COMMERCIAL',
        visibility: 'PUBLIC',
        licenseSpdx: null,
      });
      const html = renderToStaticMarkup(
        createElement(DiscoveryCampaigns, {
          publicProjects: [jam, commercial],
          otherProjects: [],
          kinds: ['COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'],
          categories: ['games'],
          filters: noFilters,
          viewer: false,
        }),
      );
      expect(html).toContain('Public projects');
      expect(html.match(/<article/g)).toHaveLength(2);
      expect(html).toContain('Community');
      expect(html).toContain('Commercial');
      expect(html).toContain('License not declared');
      // A saved category reads as a label, on the card and on its filter.
      expect(html).toContain('Community · Games');
      expect(html).toContain('>Games</a>');
      expect(html).toContain('href="/projects/atlas-desk/quests"');
      expect(html).toContain('aria-label="View quests for atlas desk"');
      expect(html).not.toContain('Fuel');
      // The kind label "Open source" never appears for a jam or a commercial project.
      expect(html).not.toContain('Open source');
      expect(html).not.toMatch(/public campaign|active campaign|funds raised|funded/i);
      expect(html).not.toContain('Other project spaces');
    });

    it('offers the ready filter only for public cards with a positive count', () => {
      const open = project('atlas', { kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: null });
      const other = project('hidden', { kind: 'OPEN_SOURCE', visibility: 'PRIVATE', licenseSpdx: null });
      const html = renderToStaticMarkup(createElement(DiscoveryCampaigns, {
        publicProjects: [open], otherProjects: [other], kinds: ['OPEN_SOURCE'], categories: [],
        filters: noFilters, viewer: true, availableByProject: { [open.id]: 2, [other.id]: 9 },
      }));
      expect(html).toContain('href="/projects/atlas/quests?available=1"');
      expect(html).toContain('href="/projects/atlas/quests"');
      expect(html).not.toContain('9 ready');
      expect(html).not.toContain('/projects/hidden/quests?available=1');
    });

    it('shows linked activity on cards without inventing a zero for a missing read', () => {
      const facts = { kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: 'MIT' };
      const linkedPulls = {
        total: 5, open: 3, drafts: 1, merged: 1, closed: 1, authors: 2, unknownAuthors: 0, openPassed: 2,
        openBounced: 0, reviewable: 1, oldestPass: 1000, ciPassed: 4, quests: 2,
      };
      const progress = {
        progress: { total: 10, active: 3, done: 0, blocked: 0, cancelled: 2 },
        waves: { total: 4, done: 0 }, originalTaskCount: null,
      };
      const html = renderToStaticMarkup(createElement(DiscoveryCampaigns, {
        publicProjects: ['piano', 'quiet', 'missing'].map((slug) => project(slug, facts)), otherProjects: [],
        kinds: ['OPEN_SOURCE'], categories: [], filters: noFilters, viewer: false,
        progressByProject: {
          'id-piano': { ...progress, linkedPulls },
          'id-quiet': { ...progress, linkedPulls: { ...linkedPulls, total: 0, open: 0, merged: 0, closed: 0, drafts: 0, openPassed: 0, reviewable: 0, ciPassed: 0, authors: 0, quests: 0, oldestPass: null } },
          'id-missing': null,
        },
      }));
      expect(html).toContain('href="/projects/piano#linked-pull-requests"');
      expect(html).toContain('5 linked PRs');
      expect(html).toContain('3 open');
      expect(html).toContain('1 merged');
      expect(html).toContain('1 closed');
      expect(html.match(/No linked PRs/g)).toHaveLength(1);
      expect(html).not.toContain('/projects/missing#linked-pull-requests');
      expect(html).toContain('Current scope 0%');
      expect(html).toContain('0 of 4 waves complete');
      expect(html).toContain('0 of 10 quests delivered');
      expect(html).toContain('3 in progress');
    });

    it('gives every project the same card, the most recently active first', () => {
      const now = Date.UTC(2026, 11, 10);
      const day = 86_400_000;
      const open = { kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: 'MIT' };
      const html = renderToStaticMarkup(
        createElement(DiscoveryCampaigns, {
          publicProjects: [project('quiet', open), project('older', open), project('busy', open)],
          otherProjects: [],
          kinds: [],
          categories: [],
          filters: noFilters,
          viewer: false,
          now,
          activityByProject: {
            'id-older': { kind: 'merged', taskId: 'tsk_import', questTitle: 'Fix the importer', at: now - 40 * day },
            'id-busy': { kind: 'claimed', taskId: 'tsk_export', questTitle: 'Export to WebM', at: now - 2 * day },
          },
        }),
      );
      expect(html).not.toContain('Featured');
      expect(html.match(/<article/g)).toHaveLength(3);
      const order = [...html.matchAll(/<h3><a[^>]*href="\/projects\/([a-z]+)"/g)].map((match) => match[1]);
      expect(order).toEqual(['busy', 'older', 'quiet']);
      expect(html).toContain('Claimed 2 days ago');
      expect(html).toContain('Export to WebM');
      expect(html).toContain('Merged last month');
      expect(html).toMatch(/<a[^>]+href="\/projects\/older\/quests\/tsk_import"[^>]*>Fix the importer<\/a>/);
      expect(html).toContain('href="/projects/busy/quests/tsk_export"');
      expect(html).toContain('No activity yet');
    });

    it('keeps non-public results in a separate section with their actual visibility and kind', () => {
      const jam = project('summer-jam', { kind: 'COMMUNITY_JAM', visibility: 'PUBLIC', licenseSpdx: null });
      const unlisted = project('quiet-tools', { kind: 'OPEN_SOURCE', visibility: 'UNLISTED', licenseSpdx: 'MIT' });
      const hidden = project('studio-notes', { kind: 'COMMUNITY_JAM', visibility: 'PRIVATE', licenseSpdx: null });
      const html = renderToStaticMarkup(
        createElement(DiscoveryCampaigns, {
          publicProjects: [jam],
          otherProjects: [unlisted, hidden],
          kinds: ['COMMUNITY_JAM'],
          categories: [],
          filters: noFilters,
          viewer: true,
        }),
      );
      const secondary = html.indexOf('Also visible to you');
      expect(secondary).toBeGreaterThan(html.indexOf('id="campaign-title"'));
      expect(html).toContain('Unlisted');
      expect(html).toContain('Private');
      // The unlisted project's actual kind stays on its own card, after the public section.
      expect(html.indexOf('Open source')).toBeGreaterThan(secondary);
      expect(html.slice(0, secondary)).not.toContain('Open source');
      expect(html).toContain('3 results');
    });

    it('sets the empty result apart from the section heading', () => {
      const html = renderToStaticMarkup(
        createElement(DiscoveryCampaigns, {
          publicProjects: [],
          otherProjects: [],
          kinds: [],
          categories: [],
          filters: noFilters,
          viewer: false,
        }),
      );
      // The empty state sits in its own spaced block, not directly under the heading row.
      expect(html).toMatch(/<div class="[^"]*emptyResults[^"]*"><div class="td-empty"[^>]*><p class="td-empty-title">No public projects yet\.</);
    });
  });

  it('extracts the first story paragraph without repeating a Markdown heading', () => {
    expect(firstStoryParagraph('# Project\n\nBuild together.\nAcross two lines.', 'Fallback')).toBe(
      'Build together. Across two lines.',
    );
    expect(firstStoryParagraph('# Project', 'Fallback')).toBe('Fallback');
    expect(firstStoryParagraph('![Image](/api/v1/project-media/pim_one)\n\nActual story.', 'Fallback')).toBe('Actual story.');
    expect(firstStoryParagraph('![Image](/api/v1/project-media/pim_one)', 'Fallback')).toBe('Fallback');
    expect(firstStoryParagraph('**Coding agents should not start from a blank page.** build-commons is *open*.', 'F')).toBe(
      'Coding agents should not start from a blank page. build-commons is open.',
    );
    expect(firstStoryParagraph('> Build a village together. See [the plan](https://x.test) and `npm start`.', 'F')).toBe(
      'Build a village together. See the plan and npm start.',
    );
    expect(firstStoryParagraph('1. First step\n2. snake_case_name stays', 'F')).toBe('First step snake_case_name stays');
    expect(firstStoryParagraph('An _important_ word and __strong__ text.', 'F')).toBe('An important word and strong text.');
    expect(firstStoryParagraph('See https://example.org/api__v2__docs and `__init__`.', 'F')).toBe('See https://example.org/api__v2__docs and __init__.');
    expect(firstStoryParagraph('Read the [guide](https://example.org/wiki/Guide_(v2)) first.', 'F')).toBe('Read the guide first.');
    expect(firstStoryParagraph('![Banner](https://example.org/banner.png)\n\nThe real story.', 'F')).toBe('The real story.');
    expect(firstStoryParagraph('![Banner](https://example.org/banner.png)', 'Fallback')).toBe('Fallback');
    expect(firstStoryParagraph('Use 2 * 3 * 4 here.', 'F')).toBe('Use 2 * 3 * 4 here.');
    expect(firstStoryParagraph('Keep é_v2_é intact.', 'F')).toBe('Keep é_v2_é intact.');
    expect(firstStoryParagraph('*See https://example.org*', 'F')).toBe('See https://example.org');
    expect(firstStoryParagraph('![Banner](banner.png "Cover")\n\nThe story.', 'F')).toBe('The story.');
    expect(firstStoryParagraph('Odd \uE0000\uE000 marks.', 'F')).toBe('Odd 0 marks.');
  });
});
