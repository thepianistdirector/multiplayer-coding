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
 * Intrinsic dimensions. The fourteen source PNGs are all 1672 by 941. The six
 * prepared research projects have no record here: their covers are ordinary
 * maintainer uploads, and until one is saved they use the decorative fallback.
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
