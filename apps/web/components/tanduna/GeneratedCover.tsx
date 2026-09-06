import styles from './GeneratedCover.module.css';

/**
 * AI-generated reference images for the four prepared public projects.
 *
 * These are ideas to build from zero: each picture shows what the project wants
 * to make, not software that exists. The map is exact by slug and static; there is
 * no provider, storage or upload path behind it, and no other project gets an
 * image from here. Callers fall back to their existing generated scenes for every
 * other slug.
 */

export const GENERATED_COVER_CAPTION = 'AI-generated reference · Planned product';
export const GENERATED_COVER_NOTE = 'A visual reference for what we want to build. No working product exists yet.';

export type GeneratedCoverRecord = {
  src: string;
  /** Names the picture as a concept, never as a screenshot. */
  alt: string;
  width: number;
  height: number;
};

/* Every source PNG is 1672 by 941. */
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
};

/** The reference image for one of the four prepared projects, or null for any other slug. */
export function generatedCover(slug: string): GeneratedCoverRecord | null {
  return Object.prototype.hasOwnProperty.call(GENERATED_COVERS, slug) ? (GENERATED_COVERS[slug] ?? null) : null;
}

/**
 * The picture with its short, always-visible caption. Fills a positioned parent
 * (the parent keeps its own aspect ratio, radius and border); the image takes the
 * remaining height with a centred cover fit, so the caption never sits on top of
 * the picture and never clips at narrow widths.
 */
export function GeneratedCover({ cover, priority = false }: { cover: GeneratedCoverRecord; priority?: boolean }) {
  return (
    <figure className={styles.cover}>
      <img
        className={styles.image}
        src={cover.src}
        alt={cover.alt}
        width={cover.width}
        height={cover.height}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
      />
      <figcaption className={styles.caption}>{GENERATED_COVER_CAPTION}</figcaption>
    </figure>
  );
}
