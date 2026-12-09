import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Project, ScopedProposalView } from '@multiplayer/server';
import { CampaignProject } from '../components/tanduna/CampaignProject';
import { CampaignCapacityPreview } from '../components/tanduna/CampaignCapacityPreview';
import { DiscoveryCampaigns } from '../components/tanduna/DiscoveryCampaigns';
import {
  capacitySlider,
  compareTheoreticalCapacity,
  exploreHref,
  firstParam,
  firstStoryParagraph,
  formatDeveloperRange,
  isPublicCampaign,
  isPublicOpenSource,
  isPublicProject,
  type ResourceEstimate,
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

const estimate: ResourceEstimate = {
  min: 20_000,
  max: 50_000,
  basis: 'Scoped work breakdown',
  provenance: 'Proposal author',
};

const option = {
  id: 'option-1',
  key: 'focused',
  label: 'Focused build',
  explanation: 'Build the smallest coherent slice.',
  estimatedTokens: { ...estimate, min: 50_000, max: 150_000 },
  estimatedDeveloperMinutes: { ...estimate, min: 240, max: 360 },
  risks: ['Scope may change after review.'],
  sortOrder: 0,
};

describe('campaign contribution actions', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  it('offers reading alternatives when estimates are missing or zero and previews usable estimates', () => {
    for (const estimatedTokens of [null, { ...estimate, min: 0, max: 0 }, estimate]) {
      const html = renderToStaticMarkup(createElement(CampaignProject, {
        project: { ...project('fixture', { kind: 'OPEN_SOURCE', visibility: 'PUBLIC', licenseSpdx: 'MIT' }), status: 'ACTIVE' },
        tasks: [], releases: [], proposals: [], members: [], channels: [], storySections: null,
        capacityProposal: { proposal: { id: 'proposal', title: 'Choose an approach', body: '', status: 'DISCUSSION', advisory: null }, options: [{ ...option, estimatedTokens }] } as unknown as ScopedProposalView,
        membershipLabel: null, actions: null, joinHint: null,
      }));
      expect(html).toContain('Read the open poll');
      if (estimatedTokens === estimate) {
        expect(html).toContain('theoretical-capacity');
      } else {
        expect(html).not.toContain('theoretical-capacity');
        expect(html).toContain(option.label);
      }
    }
  });
});

describe('campaign discovery helpers', () => {
  it('builds stable discovery links and uses only the first query value', () => {
    expect(firstParam(['games', 'science'])).toBe('games');
    expect(exploreHref({ q: 'local memory', kind: 'OPEN_SOURCE', category: 'developer-tools' })).toBe(
      '/explore?q=local+memory&kind=OPEN_SOURCE&category=developer-tools',
    );
    expect(exploreHref({})).toBe('/explore');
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
    // The earlier name reads the same fact for consumers that still import it.
    expect(publicProjects.map(isPublicCampaign)).toEqual(publicProjects.map(isPublicProject));
    // The retained narrower helper keeps its contract and stays distinct; a declared
    // MIT license or an open-source kind is not crowdfunding readiness.
    expect(publicProjects.map(isPublicOpenSource)).toEqual([true, true, false, false]);
    expect(notPublic.map(isPublicOpenSource)).toEqual([false, false]);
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
          featured: { project: jam, proposal: null },
          kinds: ['COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'],
          categories: ['games'],
          filters: noFilters,
          jams: [],
          viewer: false,
        }),
      );
      expect(html).toContain('Public projects');
      expect(html).toContain('More public projects');
      expect(html).toContain('Community jam');
      expect(html).toContain('Commercial');
      expect(html).toContain('License not declared');
      expect(html).toContain('In preparation');
      // The kind label "Open source" never appears for a jam or a commercial project.
      expect(html).not.toContain('Open source');
      expect(html).not.toMatch(/public campaign|active campaign|funds raised|funded/i);
      expect(html).not.toContain('Other project spaces');
    });

    it('keeps non-public results in a separate section with their actual visibility and kind', () => {
      const jam = project('summer-jam', { kind: 'COMMUNITY_JAM', visibility: 'PUBLIC', licenseSpdx: null });
      const unlisted = project('quiet-tools', { kind: 'OPEN_SOURCE', visibility: 'UNLISTED', licenseSpdx: 'MIT' });
      const hidden = project('studio-notes', { kind: 'COMMUNITY_JAM', visibility: 'PRIVATE', licenseSpdx: null });
      const html = renderToStaticMarkup(
        createElement(DiscoveryCampaigns, {
          publicProjects: [jam],
          otherProjects: [unlisted, hidden],
          featured: null,
          kinds: ['COMMUNITY_JAM'],
          categories: [],
          filters: noFilters,
          jams: [],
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
          featured: null,
          kinds: [],
          categories: [],
          filters: noFilters,
          jams: [],
          viewer: false,
        }),
      );
      // The empty state sits in its own spaced block, not directly under the heading row.
      expect(html).toMatch(/<div class="[^"]*emptyResults[^"]*"><div class="td-empty"[^>]*><p class="td-empty-title">No public projects yet\.</);
    });
  });

  it('compares a hypothetical capacity directly with the saved range', () => {
    expect(compareTheoreticalCapacity(12_000, estimate)).toEqual({ kind: 'below', difference: 8_000 });
    expect(compareTheoreticalCapacity(20_000, estimate)).toEqual({ kind: 'within' });
    expect(compareTheoreticalCapacity(50_000, estimate)).toEqual({ kind: 'within' });
    expect(compareTheoreticalCapacity(64_000, estimate)).toEqual({ kind: 'above', difference: 14_000 });
    expect(compareTheoreticalCapacity(64_000, null)).toEqual({ kind: 'unknown' });
  });

  it('derives slider bounds from the estimate and omits a meaningless zero-only control', () => {
    expect(capacitySlider(estimate)).toEqual({ min: 0, max: 100_000, step: 1, initial: 20_000 });
    expect(
      capacitySlider({
        ...estimate,
        min: 50_000,
        max: 150_000,
      }),
    ).toEqual({ min: 0, max: 300_000, step: 1, initial: 50_000 });
    expect(capacitySlider({ ...estimate, min: 0, max: 0 })).toBeNull();
    expect(capacitySlider(null)).toBeNull();
  });

  it('keeps exact keyboard range values synchronized with the comparison', () => {
    const saved = { ...estimate, min: 50_000, max: 150_000 };
    const slider = capacitySlider(saved);
    expect(slider?.initial).toBe(50_000);
    expect(slider ? slider.initial + slider.step : null).toBe(50_001);
    expect(compareTheoreticalCapacity(50_001, saved)).toEqual({ kind: 'within' });
  });

  it('renders exact native range values and keeps an unknown estimate distinct from zero', () => {
    const known = renderToStaticMarkup(
      createElement(CampaignCapacityPreview, { options: [option], recommendation: null }),
    );
    expect(known).toContain('step="1"');
    expect(known).toContain('value="50000"');
    expect(known).toContain('50,000 tokens');

    const unknown = renderToStaticMarkup(
      createElement(CampaignCapacityPreview, {
        options: [{ ...option, estimatedTokens: null }],
        recommendation: null,
      }),
    );
    expect(unknown).toContain('Token estimate unavailable');
    expect(unknown).not.toContain('>0 tokens<');
  });

  it('labels a saved recommendation and renders its actual origin details', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignCapacityPreview, {
        options: [option],
        recommendation: {
          recommendedOptionKey: 'focused',
          explanation: 'Best fit for the stated scope.',
          source: 'Local proposal author',
          model: 'None',
          provenance: 'Illustrative local estimate',
        },
      }),
    );
    expect(html).toContain('Saved recommendation');
    expect(html).toContain('Local proposal author');
    expect(html).toContain('Illustrative local estimate');
    expect(html).not.toContain('Author recommendation');
  });

  it('formats saved person-minute estimates without turning them into elapsed delivery time', () => {
    expect(formatDeveloperRange({ ...estimate, min: 90, max: 150 })).toBe('1h 30m - 2h 30m');
    expect(formatDeveloperRange({ ...estimate, min: 60, max: 60 })).toBe('1h');
    expect(formatDeveloperRange(null)).toBeNull();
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
