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
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import { PREPARED_CAMPAIGN_SLUGS, type LandingCampaign } from '../lib/landing-campaigns';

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
    expect(slugs).toHaveLength(20);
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

  it('gives every featured landing project a concept record whose alt is framed as a planned product', () => {
    expect(PREPARED_CAMPAIGN_SLUGS).toHaveLength(6);
    for (const slug of PREPARED_CAMPAIGN_SLUGS) {
      const record = generatedCover(slug);
      expect(record, slug).not.toBeNull();
      expect(record!.src).toBe(`/project-references/${slug}-concept.png`);
      expect(record!.alt).toMatch(/^AI-generated concept/);
      expect(record!.alt).toMatch(/A reference for a planned product, not a screenshot\.$/);
    }
  });
});

describe('generated cover rendering', () => {
  // Shared children compile to classic React.createElement calls without their own import.
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  const commonwild = GENERATED_COVERS.commonwild!;

  it('serves the same PNG through the image optimizer with responsive width candidates and the given sizes', () => {
    const sizes =
      '(min-width: 1280px) 400.67px, (min-width: 1025px) calc(33.334vw - 26px), (min-width: 681px) calc(50vw - 30px), calc(100vw - 30px)';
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

  function campaign(slug: string): LandingCampaign {
    return {
      slug,
      name: slug,
      tagline: `${slug} tagline`,
      owner: null,
      state: 'preparing',
      category: 'games',
      href: `/projects/${slug}`,
      tasksHref: `/p/${slug}/tasks`,
      excerpt: '',
      plan: { done: 0, active: 0, open: 1, total: 1 },
      members: 1,
      releases: 0,
      openDecisions: 0,
      nextDecision: null,
      nextTasks: [],
    };
  }

  it('Explore: the featured stage preloads its cover with the stage hint; cards and other spaces stay lazy with the card hint', () => {
    const html = renderToStaticMarkup(
      createElement(DiscoveryCampaigns, {
        publicProjects: [project('commonwild'), project('motion-foundry'), project('summer-jam')],
        otherProjects: [project('lore-commons')],
        featured: { project: project('commonwild'), proposal: null },
        kinds: [],
        categories: [],
        filters: { q: '', kind: '', category: '' },
        jams: [],
        viewer: true,
      }),
    );
    const imgs = images(html);
    const [stage] = bySlug(imgs, 'commonwild');
    const [card] = bySlug(imgs, 'motion-foundry');
    const [other] = bySlug(imgs, 'lore-commons');
    expect(stage?.attrs.fetchpriority).toBe('high');
    expect(stage?.attrs.loading).toBeUndefined();
    expect(stage?.attrs.sizes).toBe(
      '(min-width: 1280px) 641.81px, (min-width: 821px) calc(51.924vw - 22.8px), (min-width: 681px) calc(100vw - 42px), calc(100vw - 30px)',
    );
    expect(card?.attrs.loading).toBe('lazy');
    expect(card?.attrs.sizes).toBe(
      '(min-width: 1280px) 400.67px, (min-width: 1025px) calc(33.334vw - 26px), (min-width: 681px) calc(50vw - 30px), calc(100vw - 30px)',
    );
    expect(other?.attrs.loading).toBe('lazy');
    // The other-spaces grid has 12px gaps where the main grid has 16px, so its columns are a little wider.
    expect(other?.attrs.sizes).toBe(
      '(min-width: 1280px) 403.34px, (min-width: 1025px) calc(33.334vw - 23.33px), (min-width: 681px) calc(50vw - 28px), calc(100vw - 30px)',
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
      '(min-width: 1280px) 479.1px, (min-width: 901px) calc(40.375vw - 37.7px), (min-width: 651px) calc(100vw - 50px), calc(100vw - 34px)',
    );
    expect(hero?.attrs.alt).toBe(GENERATED_COVERS['patchwork-studio']!.alt);
    expect(html).toContain(GENERATED_COVER_CAPTION);
  });

  it('Landing: the lead cover is preloaded with the lead hint; grid cards stay lazy with the card hint', () => {
    const html = renderToStaticMarkup(
      createElement(LandingPresentation, {
        viewer: null,
        campaigns: [campaign('commonwild'), campaign('motion-foundry'), campaign('lore-commons'), campaign('nowhere')],
        state: 'preparing',
        presentation: null,
        totals: { projects: 4, tasks: 4, decisions: 0 },
      }),
    );
    const imgs = images(html);
    const [lead] = bySlug(imgs, 'commonwild');
    const cards = [...bySlug(imgs, 'motion-foundry'), ...bySlug(imgs, 'lore-commons')];
    expect(lead?.attrs.fetchpriority).toBe('high');
    expect(lead?.attrs.loading).toBeUndefined();
    // At 390px this resolves to 348px, the measured rendered width, so the 384w candidate is chosen at 1x.
    expect(lead?.attrs.sizes).toBe(
      '(min-width: 1344px) 744.5px, (min-width: 930px) calc(58.334vw - 39.5px), (min-width: 900px) calc(100vw - 427px), (min-width: 768px) calc(100vw - 66px), calc(100vw - 42px)',
    );
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(card.attrs.loading).toBe('lazy');
      expect(card.attrs.fetchpriority).toBeUndefined();
      expect(card.attrs.sizes).toBe(
        '(min-width: 1344px) 414px, (min-width: 1024px) calc(33.334vw - 34px), (min-width: 768px) calc(50vw - 42px), (min-width: 640px) calc(50vw - 30px), calc(100vw - 42px)',
      );
    }
    // Exactly one preloaded picture on the page.
    expect(imgs.filter((img) => img.attrs.fetchpriority === 'high')).toHaveLength(1);
  });
});
