import Image from 'next/image';
import styles from './GeneratedCover.module.css';

/**
 * AI-generated reference images for the prepared public projects.
 *
 * These are ideas to build from zero: each picture shows what the project wants
 * to make, not software that exists. The map is exact by slug and static; there is
 * no provider, storage or upload path behind it, and no other project gets an
 * image from here. Callers fall back to their existing generated scenes for every
 * other slug.
 *
 * Serving: every record points at an immutable PNG under `public/`. The picture is
 * rendered through the Next image runtime, which serves a resized, re-encoded
 * candidate from that same file for the width the browser actually needs; the
 * original PNG stays where it is and is never edited. Only these known public
 * assets go through that route. Uploaded, viewer-bound media keeps its own path.
 */

export const GENERATED_COVER_CAPTION = 'Concept art';
export const GENERATED_COVER_NOTE = 'Concept art for the planned product.';

export type GeneratedCoverRecord = {
  src: string;
  /** Names the picture as a concept, never as a screenshot. */
  alt: string;
  width: number;
  height: number;
};

/*
 * Legacy and default intrinsic dimensions. The original fourteen source PNGs are
 * all 1672 by 941. Later records state each image's measured width and height,
 * which may differ by a pixel, so the rendered aspect ratio matches the file.
 */
const WIDTH = 1672;
const HEIGHT = 941;

export const GENERATED_COVERS: Readonly<Record<string, GeneratedCoverRecord>> = {
  commonwild: {
    src: '/project-references/commonwild-concept.png',
    alt:
      'AI-generated concept illustration for Commonwild: a cooperative village at dusk, with lantern-lit paths, a season bell and neighbours gardening and building together. A reference for a planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'motion-foundry': {
    src: '/project-references/motion-foundry-concept.png',
    alt:
      'AI-generated concept illustration for Motion Foundry: an imagined open-source video editor with a preview frame, a clip timeline and audio tracks. A reference for a planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'lore-commons': {
    src: '/project-references/lore-commons-concept.png',
    alt:
      'AI-generated concept illustration for Lore Commons: an imagined local research workspace with source documents, a highlighted passage and field notes linked back to it. A reference for a planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'patchwork-studio': {
    src: '/project-references/patchwork-studio-concept.png',
    alt:
      'AI-generated concept illustration for Patchwork Studio: an imagined app builder assembling a volunteer signup form, an action and a signups table. A reference for a planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'manyfold-lands': {
    src: '/project-references/manyfold-lands-concept.png',
    alt:
      'AI-generated concept for Manyfold Lands: a waterside fantasy town with bridges, windmills and people building a wooden walkway. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'drift-concord': {
    src: '/project-references/drift-concord-concept.png',
    alt:
      'AI-generated concept for Drift Concord: a spacecraft crew repairing machinery above a planet, with a damaged station outside. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'wonder-relay': {
    src: '/project-references/wonder-relay-concept.png',
    alt:
      'AI-generated concept for Wonder Relay: cloth and wooden characters building a bridge beside a glowing portal and floating islands. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'context-harbor': {
    src: '/project-references/context-harbor-concept.png',
    alt:
      'AI-generated concept for Context Harbor: categorized personal context cards linked to imagined writing, research and planning tools. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'intent-relay': {
    src: '/project-references/intent-relay-concept.png',
    alt:
      'AI-generated concept for Intent Relay: an imagined supplier-order workflow with linked steps, proposed changes and a recovery panel. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'rehearsal-worlds': {
    src: '/project-references/rehearsal-worlds-concept.png',
    alt:
      'AI-generated concept for Rehearsal Worlds: an imagined customer-return simulation connecting sales, support, a stockroom and a delivery bay. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'folio-commons': {
    src: '/project-references/folio-commons-concept.png',
    alt:
      'AI-generated concept for Folio Commons: an imagined workspace linking a budget spreadsheet, report edits and presentation charts. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'compute-commons': {
    src: '/project-references/compute-commons-concept.png',
    alt:
      'AI-generated concept for Compute Commons: an imagined shared-compute workbench with networked computers and a research job board. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'renewal-engine': {
    src: '/project-references/renewal-engine-concept.png',
    alt:
      'AI-generated concept for Renewal Engine: a mechanical module swap beside old and proposed code panels and an illustrated behavior comparison. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'matter-commons': {
    src: '/project-references/matter-commons-concept.png',
    alt:
      'AI-generated concept for Matter Commons: an exploded environmental sensor design beside a circuit diagram, parts list and manufacturing drawing. Planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'vital-rehearsal': {
    src: '/project-references/vital-rehearsal-concept.png',
    alt:
      'AI-generated concept for Vital Rehearsal: an imagined translucent, non-graphic heart and lung model beside a synthetic care timeline. Imagined future software, not a science result. A reference for a planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'grid-horizons': {
    src: '/project-references/grid-horizons-concept.png',
    alt:
      'AI-generated concept for Grid Horizons: a fictional feeder with a transformer, solar array and battery storage, beside energy-flow panels. Imagined future software, not a science result. A reference for a planned product, not a screenshot.',
    width: 1671,
    height: 941,
  },
  'earth-rehearsal': {
    src: '/project-references/earth-rehearsal-concept.png',
    alt:
      'AI-generated concept for Earth Rehearsal: a fictional watershed with a reservoir and wetland, beside mass-balance panels. Imagined future software, not a science result. A reference for a planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
  'civic-safelab': {
    src: '/project-references/civic-safelab-concept.png',
    alt:
      'AI-generated concept for Civic Safelab: a faceless synthetic plaza with coarse event regions, beside privacy and utility panels. Imagined future software, not a science result. A reference for a planned product, not a screenshot.',
    width: 1671,
    height: 941,
  },
  'lean-model-lab': {
    src: '/project-references/lean-model-lab-concept.png',
    alt:
      'AI-generated concept for Lean Model Lab: an imagined model-workload comparison with prefill and decode timelines and nonnumeric tradeoff plots. Imagined future software, not a science result. A reference for a planned product, not a screenshot.',
    width: 1671,
    height: 941,
  },
  'research-continuum': {
    src: '/project-references/research-continuum-concept.png',
    alt:
      'AI-generated concept for Research Continuum: an imagined question-to-experiment evidence graph with confirmation and reproduction branches. Imagined future software, not a science result. A reference for a planned product, not a screenshot.',
    width: WIDTH,
    height: HEIGHT,
  },
};

/** The reference image for one of the prepared projects, or null for any other slug. */
export function generatedCover(slug: string): GeneratedCoverRecord | null {
  return Object.prototype.hasOwnProperty.call(GENERATED_COVERS, slug) ? (GENERATED_COVERS[slug] ?? null) : null;
}

/**
 * Layout hint used when a caller gives none: the picture may be as wide as the
 * viewport. Callers that know their frame pass a tighter `sizes` so a card never
 * downloads a hero-sized candidate.
 */
export const GENERATED_COVER_DEFAULT_SIZES = '100vw';

/**
 * The picture with its short, always-visible caption. Fills a positioned parent
 * (the parent keeps its own aspect ratio, radius and border); the image takes the
 * remaining height with a centred cover fit, so the caption never sits on top of
 * the picture and never clips at narrow widths.
 *
 * `sizes` describes the rendered width of the frame per breakpoint, so the browser
 * picks the smallest sufficient candidate from the srcset. `priority` preloads the
 * picture and drops lazy loading; the installed Next (15.5.23) passes
 * `fetchPriority` through unchanged rather than deriving it from `priority`, so
 * the high fetch priority is set here explicitly. Every other cover stays lazy.
 */
export function GeneratedCover({
  cover,
  priority = false,
  sizes = GENERATED_COVER_DEFAULT_SIZES,
}: {
  cover: GeneratedCoverRecord;
  priority?: boolean;
  /** Media-query list of rendered widths, e.g. `(min-width: 1024px) 33vw, 100vw`. */
  sizes?: string;
}) {
  return (
    <figure className={styles.cover}>
      <Image
        className={styles.image}
        src={cover.src}
        alt={cover.alt}
        width={cover.width}
        height={cover.height}
        sizes={sizes}
        priority={priority}
        {...(priority ? { fetchPriority: 'high' as const } : {})}
      />
      <figcaption className={styles.caption}>{GENERATED_COVER_CAPTION}</figcaption>
    </figure>
  );
}
