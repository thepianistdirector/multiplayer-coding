import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Project } from '@multiplayer/server';
import { CampaignProject } from '../components/tanduna/CampaignProject';
import { DiscoveryCampaigns } from '../components/tanduna/DiscoveryCampaigns';
import {
  GENERATED_COVERS,
  GENERATED_COVER_CAPTION,
  GENERATED_COVER_DEFAULT_SIZES,
  GeneratedCover,
  generatedCover,
} from '../components/tanduna/GeneratedCover';
import { LandingProjects } from '../components/tanduna/LandingLive';

/*
 * The reference covers are served through the Next image runtime. These tests
 * read the rendered <img> back: which file every candidate points at, which
 * widths are offered, which `sizes` hint each frame gives, and whether the
 * picture is preloaded or lazy. Class names are not the contract; the attributes are.
 */

type Img = { attrs: Record<string, string>; candidates: { url: URL; width: number }[]; file: string | null };

function decodeEntities(value: string): string {
  return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

/**
 * Every <img> in the markup, with its attributes, parsed srcset and the file the
 * optimizer was asked for. HTML attribute names are case-insensitive and React's
 * server renderer emits some in camel case (`srcSet`), so names are lower-cased.
 */
function images(html: string): Img[] {
  const out: Img[] = [];
  for (const tag of html.match(/<img\b[^>]*>/g) ?? []) {
    const attrs: Record<string, string> = {};
    for (const match of tag.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attrs[match[1]!.toLowerCase()] = decodeEntities(match[2]!);
    const candidates = (attrs.srcset ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [href, descriptor] = part.split(/\s+/) as [string, string];
        return { url: new URL(href, 'http://local.test'), width: Number.parseInt(descriptor, 10) };
      });
    const src = attrs.src ? new URL(attrs.src, 'http://local.test') : null;
    out.push({ attrs, candidates, file: src?.searchParams.get('url') ?? null });
  }
  return out;
}

const bySlug = (imgs: Img[], slug: string) => imgs.filter((img) => img.file === `/project-references/${slug}-concept.png`);

const PUBLIC_DIR = path.resolve(__dirname, '../public');

/**
 * Width and height from a PNG's IHDR chunk, which always follows the 8-byte
 * signature: two big-endian 32-bit integers at offsets 16 and 20. The file is
 * the authority for every record's size; a missing production image fails here.
 */
function pngDimensions(src: string): { width: number; height: number } {
  const bytes = readFileSync(path.join(PUBLIC_DIR, src));
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** The original fourteen records, whose source PNGs are all 1672 by 941. */
const LEGACY_SLUGS = [
  'commonwild',
  'motion-foundry',
  'lore-commons',
  'patchwork-studio',
  'manyfold-lands',
  'drift-concord',
  'wonder-relay',
  'context-harbor',
  'intent-relay',
  'rehearsal-worlds',
  'folio-commons',
  'compute-commons',
  'renewal-engine',
  'matter-commons',
] as const;

describe('generated cover records', () => {
  it('keeps the exact static slug map: one immutable public PNG per prepared project, sized as its file header says', () => {
    const slugs = Object.keys(GENERATED_COVERS);
    expect(slugs).toHaveLength(14);
    for (const slug of slugs) {
      const record = GENERATED_COVERS[slug]!;
      expect(record.src).toBe(`/project-references/${slug}-concept.png`);
      expect(pngDimensions(record.src), slug).toEqual({ width: record.width, height: record.height });
      expect(record.alt).toMatch(/^AI-generated concept/);
      expect(record.alt).toMatch(/not a screenshot/i);
      expect(generatedCover(slug)).toBe(record);
    }
    // The fourteen original records keep their original size.
    for (const slug of LEGACY_SLUGS) {
      expect(GENERATED_COVERS[slug], slug).toMatchObject({ width: 1672, height: 941 });
    }
    expect(generatedCover('summer-jam')).toBeNull();
    expect(generatedCover('constructor')).toBeNull();
    expect(generatedCover('hasOwnProperty')).toBeNull();
    expect(GENERATED_COVER_CAPTION).toBe('Concept art');
    expect(GENERATED_COVER_DEFAULT_SIZES).toBe('100vw');
  });

  it('leaves the six research projects under uploaded-image ownership, with no bundled fallback record', () => {
    const research = ['vital-rehearsal', 'grid-horizons', 'earth-rehearsal', 'civic-safelab', 'lean-model-lab', 'research-continuum'];
    for (const slug of research) expect(generatedCover(slug)).toBeNull();
  });
});

describe('generated cover rendering', () => {
  // Shared children compile to classic React.createElement calls without their own import.
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  const commonwild = GENERATED_COVERS.commonwild!;

  it('serves the same PNG through the image optimizer with responsive width candidates and the given sizes', () => {
    const sizes =
      '(min-width: 1344px) 414px, not (max-width: 1024px) calc(33.334vw - 34px), (min-width: 768px) calc(50vw - 42px), not (max-width: 680px) calc(50vw - 30px), (max-width: 359px) 96px, 116px';
    const html = renderToStaticMarkup(createElement(GeneratedCover, { cover: commonwild, sizes }));
    const [img] = images(html);
    expect(img).toBeDefined();
    const { attrs, candidates } = img!;

    // Identity: every candidate and the fallback src ask the optimizer for exactly this file.
    expect(img!.file).toBe(commonwild.src);
    expect(candidates.length).toBeGreaterThan(1);
    for (const candidate of candidates) {
      expect(candidate.url.pathname).toBe('/_next/image');
      expect(candidate.url.searchParams.get('url')).toBe(commonwild.src);
      expect(candidate.url.searchParams.get('w')).toBe(String(candidate.width));
    }
    // Responsive: candidates cover card widths, not only the 1672px source's 1x and 2x.
    const widths = candidates.map((candidate) => candidate.width);
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(Math.min(...widths)).toBeLessThanOrEqual(384);
    expect(widths).toContain(640);
    expect(widths).toContain(1080);
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(1672);
    // A card-sized hint reaches the browser unchanged.
    expect(attrs.sizes).toBe(sizes);
    // Intrinsic dimensions, alt and caption are the record's, exactly.
    expect(attrs.width).toBe('1672');
    expect(attrs.height).toBe('941');
    expect(attrs.alt).toBe(commonwild.alt);
    expect(attrs.decoding).toBe('async');
    expect(html).toMatch(new RegExp(`<figcaption[^>]*>${GENERATED_COVER_CAPTION}</figcaption>`));
    expect(html).toContain('<figure');
  });

  it('keeps a plain cover lazy and makes only a priority cover eager and high priority', () => {
    const lazy = images(renderToStaticMarkup(createElement(GeneratedCover, { cover: commonwild, sizes: '100vw' })))[0]!;
    expect(lazy.attrs.loading).toBe('lazy');
    expect(lazy.attrs.fetchpriority).toBeUndefined();

    const eager = images(
      renderToStaticMarkup(createElement(GeneratedCover, { cover: commonwild, sizes: '100vw', priority: true })),
    )[0]!;
    expect(eager.attrs.loading).toBeUndefined();
    expect(eager.attrs.fetchpriority).toBe('high');
    expect(eager.file).toBe(commonwild.src);
  });

  it('falls back to a full-width hint when a caller gives none', () => {
    const img = images(renderToStaticMarkup(createElement(GeneratedCover, { cover: commonwild })))[0]!;
    expect(img.attrs.sizes).toBe('100vw');
  });
});

describe('generated cover call sites', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  function project(slug: string): Project {
    return {
      id: `id-${slug}`,
      slug,
      name: slug,
      tagline: `${slug} tagline`,
      category: 'games',
      descriptionMarkdown: `A story about ${slug}.`,
      kind: 'OPEN_SOURCE',
      visibility: 'PUBLIC',
      licenseSpdx: 'MIT',
      status: 'ACTIVE',
    } as unknown as Project;
  }

  it('Explore: the first card preloads its cover; the other cards and other spaces stay lazy', () => {
    const html = renderToStaticMarkup(
      createElement(DiscoveryCampaigns, {
        publicProjects: [project('commonwild'), project('motion-foundry'), project('summer-jam')],
        otherProjects: [project('lore-commons')],
        kinds: [],
        categories: [],
        filters: { q: '', kind: '', category: '' },
        viewer: true,
      }),
    );
    const imgs = images(html);
    const [first] = bySlug(imgs, 'commonwild');
    const [card] = bySlug(imgs, 'motion-foundry');
    const [other] = bySlug(imgs, 'lore-commons');
    expect(first?.attrs.fetchpriority).toBe('high');
    expect(first?.attrs.loading).toBeUndefined();
    expect(first?.attrs.sizes).toBe(card?.attrs.sizes);
    expect(card?.attrs.loading).toBe('lazy');
    expect(card?.attrs.sizes).toBe(
      '(min-width: 1344px) 414px, not (max-width: 1024px) calc(33.334vw - 34px), (min-width: 768px) calc(50vw - 42px), not (max-width: 680px) calc(50vw - 30px), (max-width: 359px) 96px, 116px',
    );
    expect(other?.attrs.loading).toBe('lazy');
    // The other-spaces grid has 12px gaps where the main grid has 16px, so its columns are a little wider.
    expect(other?.attrs.sizes).toBe(
      '(min-width: 1344px) 416.67px, not (max-width: 1024px) calc(33.334vw - 31.33px), (min-width: 768px) calc(50vw - 40px), not (max-width: 680px) calc(50vw - 28px), calc(100vw - 42px)',
    );
    // A project without a reference image gets no optimizer request at all.
    expect(imgs.filter((img) => img.file?.includes('summer-jam'))).toEqual([]);
    // Only the three prepared slugs produced images; nothing else reached the optimizer.
    expect(imgs.map((img) => img.file).sort()).toEqual([
      '/project-references/commonwild-concept.png',
      '/project-references/lore-commons-concept.png',
      '/project-references/motion-foundry-concept.png',
    ]);
  });

  it('Project page: the hero cover is preloaded with the hero hint and keeps the record’s alt', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignProject, {
        project: project('patchwork-studio'),
        tasks: [],
        releases: [],
        proposals: [],
        members: [],
        channels: [],
        storySections: null,
        capacityProposal: null,
        membershipLabel: null,
        actions: null,
        joinHint: null,
      }),
    );
    const [hero] = bySlug(images(html), 'patchwork-studio');
    expect(hero?.attrs.fetchpriority).toBe('high');
    expect(hero?.attrs.sizes).toBe(
      '(min-width: 1280px) 479.1px, not (max-width: 900px) calc(40.375vw - 37.7px), not (max-width: 650px) calc(100vw - 50px), calc(100vw - 34px)',
    );
    expect(hero?.attrs.alt).toBe(GENERATED_COVERS['patchwork-studio']!.alt);
    expect(html).toContain(GENERATED_COVER_CAPTION);
    expect(html).toMatch(/heroCover/);
  });

  it('Project page: a project with no picture has no cover at all, so its name comes first', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignProject, {
        project: project('summer-jam'),
        tasks: [],
        members: [],
        storySections: null,
        membershipLabel: null,
        actions: null,
        joinHint: null,
      }),
    );
    expect(html).toContain('<h1>summer-jam</h1>');
    expect(html).not.toMatch(/heroArt|heroCover|data-cover|data-scene/);
    expect(images(html)).toEqual([]);
  });

  it('Landing: the project cards are the ones from Projects, all lazy under the hero', async () => {
    const projects = ['commonwild', 'motion-foundry', 'summer-jam'].map((slug) => ({ project: project(slug), cover: null, progress: null, activity: null, available: null }));
    const html = renderToStaticMarkup(await LandingProjects({ data: Promise.resolve({ total: 3, openQuests: 0, readyQuests: 0, quest: null, projects }), signedIn: false }));
    const cards = images(html);
    expect(cards.map((img) => img.file).sort()).toEqual(['/project-references/commonwild-concept.png', '/project-references/motion-foundry-concept.png']);
    for (const card of cards) {
      expect(card.attrs.loading).toBe('lazy');
      expect(card.attrs.fetchpriority).toBeUndefined();
      expect(card.attrs.sizes).toBe(
        '(min-width: 1344px) 414px, not (max-width: 1024px) calc(33.334vw - 34px), (min-width: 768px) calc(50vw - 42px), not (max-width: 680px) calc(50vw - 30px), (max-width: 359px) 96px, 116px',
      );
    }
  });
});
