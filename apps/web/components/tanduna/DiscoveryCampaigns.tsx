import React from 'react';
import { DiscoveryNeeds } from './DiscoveryNeeds';
import { needKinds, needLabel } from '../../lib/project-needs-form';
import Link from 'next/link';
import type { PublicProjectNeedSummary, JamSummary, Project, ScopedProposalView } from '@multiplayer/server';
import { DiscoveryProjectCover } from './DiscoveryProjectCover';
import { Empty } from './Empty';
import { GeneratedCover, generatedCover } from './GeneratedCover';
import { Icon } from './Icon';
import { PlanMeter } from './PlanMeter';
import type { ProgressSummary } from './ProjectProgress';
import { StatusTag, Tag } from './Tag';
import { exploreHref, firstStoryParagraph, formatInteger, type ExploreFilters } from '../../lib/campaign-discovery';
import type { PlanProgress } from '../../lib/landing-campaigns';
import type { ProjectMedia } from '../../lib/project-media-form';
import { CROWDFUNDING_STATE, formatDate, kindLabel, plural, visibilityLabel } from './labels';
import styles from './DiscoveryCampaigns.module.css';

export type DiscoveryFeaturedProject = {
  project: Project;
  proposal: ScopedProposalView | null;
};

/** Earlier name kept for existing imports. */
export type DiscoveryFeaturedCampaign = DiscoveryFeaturedProject;

/*
 * Cover illustrations
 *
 * A project whose maintainers saved images shows the first of them as its cover,
 * with their own alt text and caption, marked as a concept reference only when
 * they marked it so (see DiscoveryProjectCover). Without a saved cover, the
 * prepared projects with an AI-generated reference image (an exact slug map in
 * GeneratedCover) show that picture. Every other project gets one of six
 * conceptual scenes: a playable colony, a
 * developer workshop, a collaborative sprite canvas, an orbital map, a data signal
 * mesh and a field atlas. The scene is scored from the project's own words. Words in
 * the name and slug weigh most (a project called "Pixel Commons" is about pixels
 * before it is about games), the category next, the tagline least, so one broad
 * word such as "simulation" cannot override a project's stated identity. Projects
 * with no matching word take a stable scene from a hash of their slug.
 *
 * Every scene also has three stable variants (palette, composition tweak, mirror)
 * chosen from the slug, so two projects that share a scene still look different.
 * Every scene is decorative HTML/CSS: not a screenshot, not progress, not traction.
 */
export type SceneName = 'colony' | 'workshop' | 'canvas' | 'orbit' | 'signal' | 'atlas';
export type SceneVariant = 1 | 2 | 3;
export type ProjectArt = { scene: SceneName; variant: SceneVariant };

/* Tie-break order: the more specific pictures first. */
const SCENE_ORDER: readonly SceneName[] = ['orbit', 'canvas', 'colony', 'workshop', 'atlas', 'signal'];

const SCENE_WORDS: Record<SceneName, RegExp> = {
  colony: /\b(colony|colonies|games?|gaming|arcade|rpg|roguelike|quest|dungeon|puzzle|worlds?|play|playable|builder)\b/g,
  canvas:
    /\b(sprites?|pixels?|canvas|draw|drawing|paint|painting|art|artwork|animation|illustration|design|fonts?|typeface|palette|tileset)\b/g,
  orbit:
    /\b(orbit|orbits|orbital|space|satellites?|astro|astronomy|planets?|planetary|sky|stars?|telescope|rocket|lunar|mission)\b/g,
  workshop:
    /\b(tools?|tooling|cli|terminal|developer|developers|dev|editor|ide|build|compiler|linter|shell|sdk|runtime|framework|library|package|local|assistant|llm|inference|notebook|workspace)\b/g,
  atlas:
    /\b(maps?|mapping|geo|geographic|atlas|city|cities|civic|community|climate|trails?|garden|environment|routes?|transit|field|survey)\b/g,
  signal:
    /\b(data|datasets?|science|scientific|signal|signals|network|api|infra|infrastructure|server|analytics|ml|models?|audio|music|sensors?|research|observability|simulation|simulator|simulate|physics|metrics|telemetry)\b/g,
};

function wordScore(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

function slugHash(slug: string): number {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
}

export function projectArt(project: Pick<Project, 'slug' | 'name' | 'category' | 'tagline'>): ProjectArt {
  const name = `${project.name} ${project.slug.replace(/[-_]+/g, ' ')}`.toLowerCase();
  const category = project.category.toLowerCase();
  const tagline = project.tagline.toLowerCase();
  let best: SceneName | null = null;
  let bestScore = 0;
  for (const scene of SCENE_ORDER) {
    const pattern = SCENE_WORDS[scene];
    const total =
      3 * wordScore(name, pattern) + 2 * wordScore(category, pattern) + wordScore(tagline, pattern);
    if (total > bestScore) {
      best = scene;
      bestScore = total;
    }
  }
  const hash = slugHash(project.slug);
  const scene = best ?? SCENE_ORDER[hash % SCENE_ORDER.length] ?? 'signal';
  const variant = (((hash >>> 3) % 3) + 1) as SceneVariant;
  return { scene, variant };
}

function dots(count: number) {
  return Array.from({ length: count }, (_, index) => <b key={index} />);
}

/** Decorative cover art. The parent decides the size; the scene scales with container units. */
export function ProjectScene({ scene, variant }: { scene: SceneName; variant: SceneVariant }) {
  return (
    <span className={styles.scene} data-scene={scene} data-variant={variant} aria-hidden="true">
      {scene === 'colony' ? (
        <>
          <i className={styles.colonySun} />
          <i className={styles.colonyGround} />
          <i className={styles.colonyRiver} />
          <i className={styles.colonyPath} />
          <i className={styles.colonyBlocks}>{dots(5)}</i>
          <i className={styles.colonyTrees}>{dots(4)}</i>
          <i className={styles.colonyHud}>{dots(4)}</i>
        </>
      ) : scene === 'workshop' ? (
        <>
          <i className={styles.winFrame}>
            <b className={styles.winBar}>{dots(3)}</b>
            <b className={styles.winTree}>{dots(6)}</b>
            <b className={styles.winCode}>{dots(8)}</b>
            <b className={styles.winCursor} />
          </i>
          <i className={styles.winPanel}>{dots(3)}</i>
        </>
      ) : scene === 'canvas' ? (
        <>
          <i className={styles.artBoard}>
            <b className={styles.sprite} />
          </i>
          <i className={styles.palette}>{dots(6)}</i>
          <i className={styles.layers}>{dots(3)}</i>
          <i className={styles.cursorA} />
          <i className={styles.cursorB} />
        </>
      ) : scene === 'orbit' ? (
        <>
          <i className={styles.stars} />
          <i className={styles.rings}>{dots(3)}</i>
          <i className={styles.orbitBody} />
          <i className={styles.moons}>{dots(3)}</i>
          <i className={styles.arc} />
          <i className={styles.ticks}>{dots(4)}</i>
        </>
      ) : scene === 'signal' ? (
        <>
          <i className={styles.links}>{dots(4)}</i>
          <i className={styles.mesh}>{dots(5)}</i>
          <i className={styles.bars}>{dots(12)}</i>
          <i className={styles.readout}>{dots(2)}</i>
        </>
      ) : (
        <>
          <i className={styles.contours}>{dots(4)}</i>
          <i className={styles.route} />
          <i className={styles.pin} />
          <i className={styles.compass} />
          <i className={styles.scale}>{dots(3)}</i>
        </>
      )}
    </span>
  );
}

/*
 * Rendered widths of a reference cover in each Explore frame, derived from
 * DiscoveryCampaigns.module.css so the browser fetches the smallest sufficient
 * candidate. Page content (the header's edges) = 1280px from 1344px, 100vw − 64px from
 * 768px, 100vw − 40px below. The constants take off 1px of frame border each
 * side; the stage (2px) and card (1.5px) borders are wider, so those overstate
 * by 1–2px; other-space cards have a 1px border and match exactly. The stage cover also loses its 1px right
 * border above 820px. The column breakpoints use `not (max-width: …)` so they
 * flip at exactly the same width as the stylesheet's max-width queries, also
 * at fractional (zoomed) viewport widths.
 *
 * Stage: 1.08 of 2.08 columns of (content − 2px), −1px, above 820px; full width below.
 * Cards: 3 columns with 16px gaps above 1024px, 2 above 680px, 1 at or below.
 * Other spaces: same columns with 12px gaps.
 */
const STAGE_COVER_SIZES =
  '(min-width: 1344px) 662.58px, not (max-width: 820px) calc(51.924vw - 35.26px), (min-width: 768px) calc(100vw - 66px), calc(100vw - 42px)';
const CARD_COVER_SIZES =
  '(min-width: 1344px) 414px, not (max-width: 1024px) calc(33.334vw - 34px), (min-width: 768px) calc(50vw - 42px), not (max-width: 680px) calc(50vw - 30px), calc(100vw - 42px)';
const OTHER_COVER_SIZES =
  '(min-width: 1344px) 416.67px, not (max-width: 1024px) calc(33.334vw - 31.33px), (min-width: 768px) calc(50vw - 40px), not (max-width: 680px) calc(50vw - 28px), calc(100vw - 42px)';

/**
 * One project's cover: the saved image when the maintainers chose one, else the
 * reference image when the slug has one, else the decorative scene. The saved
 * image falls back to that same art if it cannot be served. `note` adds the
 * scene's corner label; the reference image carries its own caption. `priority`
 * loads the picture eagerly for the featured stage. `sizes` is the rendered
 * width of this frame per breakpoint, for the reference image's candidates.
 */
function ProjectCover({
  project,
  media = null,
  priority = false,
  note = false,
  sizes,
}: {
  project: Pick<Project, 'slug' | 'name' | 'category' | 'tagline'>;
  /** The first saved image, when the page supplied one for this project. */
  media?: ProjectMedia | null;
  priority?: boolean;
  note?: boolean;
  sizes: string;
}) {
  const cover = generatedCover(project.slug);
  const art = cover ? (
    <GeneratedCover cover={cover} priority={priority} sizes={sizes} />
  ) : (
    <>
      <ProjectScene {...projectArt(project)} />
      {note ? <span className={styles.coverNote}>Concept illustration</span> : null}
    </>
  );
  // Keyed by media id so a cover that failed earlier is tried again when it comes back after another one.
  if (media) return <DiscoveryProjectCover key={media.id} media={media} priority={priority} showCaption={note} fallback={art} />;
  return art;
}

/**
 * The cover link is decorative when it only repeats the generated or scene art,
 * and it is never a tab stop; the title link is the keyboard route. When the
 * maintainers chose a cover, its alt text, caption, reference label and any
 * unavailable status are their words, so the link stays in the reading order
 * for assistive technology.
 */
function coverLinkA11y(media: ProjectMedia | null): { 'aria-hidden'?: 'true'; tabIndex: -1 } {
  return media ? { tabIndex: -1 } : { 'aria-hidden': 'true', tabIndex: -1 };
}

/** The declared SPDX identifier, or the plain fact that none was declared. Never inferred from kind or visibility. */
function declaredLicense(licenseSpdx: string | null): string {
  return licenseSpdx ?? 'License not declared';
}

/** The actual kind first, then the saved free-text category when there is one: "Community jam · games". */
function kindAndCategory(project: Pick<Project, 'kind' | 'category'>): string {
  const kind = kindLabel(project.kind);
  return project.category ? `${kind} · ${project.category}` : kind;
}

/**
 * A card's progress line: the small plan meter and, when the project has waves
 * with current scope, the waves-complete count (named waves with noncancelled
 * current tasks; the frozen all-wave overview is a separate view). Every figure
 * is projected from the canonical
 * published-scope summary root supplied; `open` is the rest of the current scope
 * (not started or blocked). Nothing here is inferred from tasks, and no link is
 * added, so the card's title and cover links stay the only anchors.
 */
function CardProgress({ summary, size }: { summary: ProgressSummary; size: 'sm' | 'md' }) {
  const { progress, waves } = summary;
  const plan: PlanProgress = {
    done: progress.done,
    active: progress.active,
    open: Math.max(0, progress.total - progress.done - progress.active),
    total: progress.total,
  };
  return (
    <div className={styles.cardProgress}>
      <PlanMeter plan={plan} size={size} originalTotal={summary.originalTaskCount} />
      {waves.total > 0 ? (
        <p className={styles.cardWaves}>
          {waves.done} of {plural(waves.total, 'wave')} complete
        </p>
      ) : null}
    </div>
  );
}

function featuredEstimate(proposal: ScopedProposalView | null) {
  return (
    proposal?.options.find(
      (option) => option.estimatedTokens !== null || option.estimatedDeveloperMinutes !== null,
    ) ?? null
  );
}

/**
 * Public discovery. Every PUBLIC project is listed as a project in preparation:
 * token crowdfunding needs an open-source project with a public GitHub
 * repository, and the records shown here carry no observed repository or license
 * evidence, so no card, count or label calls a project an active campaign.
 */
export function DiscoveryCampaigns({
  publicProjects,
  otherProjects,
  featured,
  kinds,
  categories,
  filters,
  jams,
  viewer,
  covers = {},
  progressByProject = {},
  needsByProject = {},
  needsError = false,
}: {
  /** Every PUBLIC result, independent of kind and license. None is a token campaign. */
  publicProjects: Project[];
  needsByProject?: Record<string, PublicProjectNeedSummary>;
  needsError?: boolean;
  /** Viewer-visible results that are not public (unlisted, private), shown with their actual labels. */
  otherProjects: Project[];
  featured: DiscoveryFeaturedProject | null;
  kinds: string[];
  categories: string[];
  filters: ExploreFilters;
  jams: JamSummary[];
  viewer: boolean;
  /** The first saved image per project id, as the page read it; null or absent means no saved cover. */
  covers?: Record<string, ProjectMedia | null>;
  /**
   * Canonical published-scope progress per project id, as the page read it. Null or
   * absent means unknown: the card then shows no progress, never zero or complete.
   */
  progressByProject?: Record<string, ProgressSummary | null>;
}) {
  const coverFor = (project: Pick<Project, 'id'>): ProjectMedia | null =>
    Object.prototype.hasOwnProperty.call(covers, project.id) ? (covers[project.id] ?? null) : null;
  const progressFor = (project: Pick<Project, 'id'>): ProgressSummary | null =>
    Object.hasOwn(progressByProject, project.id) ? (progressByProject[project.id] ?? null) : null;
  const filtered = Boolean(filters.q || filters.kind || filters.category || filters.needs || filters.needKind || filters.skill);
  const resultCount = publicProjects.length + otherProjects.length;
  const remaining = featured
    ? publicProjects.filter((project) => project.id !== featured.project.id)
    : publicProjects;
  const option = featuredEstimate(featured?.proposal ?? null);
  const featuredProgress = featured ? progressFor(featured.project) : null;
  const featuredStory = featured
    ? firstStoryParagraph(featured.project.descriptionMarkdown, featured.project.tagline)
    : '';

  return (
    <main className={styles.page}>
      <header className={styles.masthead}>
        <div className={styles.mastheadCopy}>
          <p className={styles.eyebrow}>
            {filters.kind ? kindLabel(filters.kind) : 'Public projects'}
          </p>
          <h1>Find a project. Give it agent time.</h1>
        </div>
        <form action="/explore" method="get" role="search" className={styles.search}>
          <label htmlFor="explore-q" className="sr-only">
            Find a project
          </label>
          <div className={`td-search ${styles.searchField}`}>
            <Icon name="search" size={15} />
            <input
              id="explore-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              placeholder="Search names, taglines, or slugs"
              autoComplete="off"
              className="td-input"
            />
          </div>
          {filters.kind ? <input type="hidden" name="kind" value={filters.kind} /> : null}
          {filters.category ? <input type="hidden" name="category" value={filters.category} /> : null}
          {filters.needs ? <input type="hidden" name="needs" value={filters.needs} /> : null}
          {filters.needKind ? <input type="hidden" name="needKind" value={filters.needKind} /> : null}
          {filters.skill ? <input type="hidden" name="skill" value={filters.skill} /> : null}
          <button type="submit" className="td-btn">
            Search
          </button>
        </form>
        {viewer ? (
          <Link href="/app/projects/new" className={`td-btn td-btn-primary ${styles.start}`}>
            Start a project
          </Link>
        ) : null}
      </header>

      <section className={styles.browse} aria-labelledby="browse-title">
        <h2 id="browse-title" className="sr-only">
          Filter projects
        </h2>
        <details className={styles.needFilters} open={Boolean(filters.needs || filters.needKind || filters.skill)}>
          <summary>
            Filter by open needs
            {filters.needs || filters.needKind || filters.skill ? <span className={styles.needFiltersOn}>On</span> : null}
          </summary>
        <form key={exploreHref(filters)} action="/explore" method="get" className={styles.needForm}>
          {(['q', 'kind', 'category'] as const).map((key) => filters[key] ? <input key={key} type="hidden" name={key} value={filters[key]} /> : null)}
          <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" name="needs" value="1" defaultChecked={Boolean(filters.needs || filters.needKind || filters.skill)} />Open needs</label>
          <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="explore-need-kind">Need kind</label><select id="explore-need-kind" name="needKind" defaultValue={filters.needKind ?? ''} className="td-input"><option value="">Any need kind</option>{needKinds.map((kind) => <option key={kind} value={kind}>{needLabel(kind)}</option>)}</select></div>
          <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="explore-skill">Skill</label><input id="explore-skill" name="skill" defaultValue={filters.skill ?? ''} className="td-input" placeholder="For example, TypeScript" /></div>
          <button className="td-btn" type="submit">Apply need filters</button>
          {filters.needKind ? <Link className="text-sm underline" href={exploreHref({ ...filters, needKind: '' })}>Clear need kind</Link> : null}
          {filters.skill ? <Link className="text-sm underline" href={exploreHref({ ...filters, skill: '' })}>Clear skill</Link> : null}
          {filters.needs || filters.needKind || filters.skill ? <Link className="text-sm underline" href={exploreHref({ ...filters, needs: '', needKind: '', skill: '' })}>Clear need filters</Link> : null}
        </form>
        </details>
        <div className={styles.filterBar}>
          <nav aria-label="Filter by project kind" className={styles.chips}>
            <Link
              href={exploreHref({ ...filters, kind: '' })}
              aria-current={filters.kind ? undefined : 'page'}
            >
              All projects
            </Link>
            {kinds.map((item) => (
              <Link
                key={item}
                href={exploreHref({ ...filters, kind: item })}
                aria-current={filters.kind === item ? 'page' : undefined}
              >
                {kindLabel(item)}
              </Link>
            ))}
          </nav>
          {categories.length > 0 ? (
            <nav aria-label="Filter by category" className={styles.chips}>
              <Link
                href={exploreHref({ ...filters, category: '' })}
                aria-current={filters.category ? undefined : 'page'}
              >
                Every category
              </Link>
              {categories.map((item) => (
                <Link
                  key={item}
                  href={exploreHref({ ...filters, category: item })}
                  aria-current={filters.category === item ? 'page' : undefined}
                >
                  {item}
                </Link>
              ))}
            </nav>
          ) : null}
          {filtered ? (
            <Link href="/explore" className={styles.clear}>
              Clear filters
            </Link>
          ) : null}
        </div>
      </section>

      {needsError ? <div role="alert" className="my-5 rounded border border-[var(--border-default)] p-4"><p>Open needs could not be loaded. Matching results are unavailable.</p><Link className="mt-2 inline-block underline" href={exploreHref(filters)}>Retry loading needs</Link></div> : null}
      {featured ? (
        <section className={styles.stage} aria-labelledby="featured-title">
          <Link
            href={`/projects/${featured.project.slug}`}
            className={styles.stageCover}
            {...coverLinkA11y(coverFor(featured.project))}
          >
            <ProjectCover project={featured.project} media={coverFor(featured.project)} priority note sizes={STAGE_COVER_SIZES} />
          </Link>
          {/*
            Identity, tagline and the primary action come first in DOM and on screen
            so a 320x700 viewport reaches them before y=650. Story, facts and the
            proposal signal with its preview link follow as details.
          */}
          <div className={styles.stageBody}>
            <p className={styles.stageEyebrow}>
              <Icon name="sparkle" size={13} />
              Featured
            </p>
            <h2 id="featured-title">
              <Link href={`/projects/${featured.project.slug}`}>{featured.project.name}</Link>
            </h2>
            <p className={styles.stageTagline}>{featured.project.tagline}</p>
            <div className={styles.stageActions}>
              <Link href={`/projects/${featured.project.slug}`} className="td-btn td-btn-primary td-btn-lg">
                Explore the project
              </Link>
            </div>
            {needsByProject[featured.project.id] ? <DiscoveryNeeds needs={needsByProject[featured.project.id]!.sample} slug={featured.project.slug} count={needsByProject[featured.project.id]!.openNeedCount} /> : null}
            {featuredProgress ? <CardProgress summary={featuredProgress} size="md" /> : null}
            <div className={styles.stageDetails}>
              {featuredStory !== featured.project.tagline ? (
                <p className={styles.stageStory}>{featuredStory}</p>
              ) : null}
              {/* Kind and declared license are separate facts; neither is implied by public visibility. */}
              <ul className={styles.stageFacts}>
                <li>{kindLabel(featured.project.kind)}</li>
                <li>{declaredLicense(featured.project.licenseSpdx)}</li>
                {featured.project.category ? <li>{featured.project.category}</li> : null}
                <li>{CROWDFUNDING_STATE}</li>
              </ul>
              {featured.proposal ? (
                <div className={styles.stageProposal}>
                  <div>
                    <StatusTag kind="proposal" status={featured.proposal.proposal.status} />
                    <b>{featured.proposal.proposal.title}</b>
                  </div>
                  {option ? (
                    <p>
                      Preview alternative: {option.label}
                      {option.estimatedTokens
                        ? ` · ${formatInteger(option.estimatedTokens.min)} - ${formatInteger(option.estimatedTokens.max)} tokens`
                        : ' · token estimate not recorded'}
                    </p>
                  ) : null}
                  <Link href={`/projects/${featured.project.slug}#capacity-title`} className={styles.stageProposalLink}>
                    Read the open poll
                    <Icon name="arrow-right" size={14} />
                  </Link>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      <section id="campaigns" className={styles.gridSection} aria-labelledby="campaign-title">
        <div className={styles.sectionHead}>
          <div>
            <h2 id="campaign-title">{featured ? 'More public projects' : 'Public projects'}</h2>
          </div>
          {needsError && (filters.needs || filters.needKind || filters.skill) ? <span>Results unavailable</span> : <span>{plural(resultCount, 'result')}</span>}
        </div>

        {needsError && (filters.needs || filters.needKind || filters.skill) ? null : remaining.length > 0 ? (
          <div className={styles.grid}>
            {remaining.map((project) => {
              const progress = progressFor(project);
              return (
              <article key={project.id} className={styles.card}>
                <Link
                  href={`/projects/${project.slug}`}
                  className={styles.cardCover}
                  {...coverLinkA11y(coverFor(project))}
                >
                  <ProjectCover project={project} media={coverFor(project)} sizes={CARD_COVER_SIZES} />
                </Link>
                <div className={styles.cardBody}>
                  <p className={styles.cardMeta}>
                    <span>{kindAndCategory(project)}</span>
                    <span>{declaredLicense(project.licenseSpdx)}</span>
                  </p>
                  <h3>
                    <Link href={`/projects/${project.slug}`}>{project.name}</Link>
                  </h3>
                  <p className={styles.cardTagline}>{project.tagline}</p>
                  {needsByProject[project.id] ? <DiscoveryNeeds needs={needsByProject[project.id]!.sample} slug={project.slug} count={needsByProject[project.id]!.openNeedCount} /> : null}
                  {progress ? <CardProgress summary={progress} size="sm" /> : null}
                </div>
              </article>
              );
            })}
          </div>
        ) : featured ? (
          <p className={styles.gridNote}>
            {filtered ? 'One public project matches these filters.' : 'This is the only public project so far.'}
          </p>
        ) : (
          <div className={styles.emptyResults}>
          <Empty
            title={filtered ? 'No public projects match.' : 'No public projects yet.'}
            body={filtered ? 'Try a shorter search or clear the filters.' : 'Projects with public visibility appear here.'}
            actions={
              filtered ? (
                <Link href="/explore" className="td-btn td-btn-sm">
                  Clear filters
                </Link>
              ) : viewer ? (
                <Link href="/app/projects/new" className="td-btn td-btn-sm">
                  Start a project
                </Link>
              ) : null
            }
          />
          </div>
        )}
      </section>

      {otherProjects.length > 0 ? (
        <section className={styles.otherSection} aria-labelledby="other-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="other-title">Also visible to you</h2>
            </div>
          </div>
          <div className={styles.otherGrid}>
            {otherProjects.map((project) => {
              const progress = progressFor(project);
              return (
              <article key={project.id} className={styles.otherCard}>
                <div className={styles.otherCover}>
                  <ProjectCover project={project} media={coverFor(project)} sizes={OTHER_COVER_SIZES} />
                </div>
                <div className={styles.otherBody}>
                  <div className={styles.otherTags}>
                    <Tag dot={false}>{kindLabel(project.kind)}</Tag>
                    <Tag dot={false} tone="muted">
                      {visibilityLabel(project.visibility)}
                    </Tag>
                  </div>
                  <h3>
                    <Link href={`/projects/${project.slug}`}>{project.name}</Link>
                  </h3>
                  <p>{project.tagline}</p>
                  {progress ? <CardProgress summary={progress} size="sm" /> : null}
                </div>
              </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {jams.length > 0 ? (
        <section className={styles.jams} aria-labelledby="jams-title">
          <div className={styles.sectionHead}>
            <div>
              <h2 id="jams-title">Build jams</h2>
            </div>
          </div>
          <div className={styles.jamList}>
            {jams.map((jam) => (
              <Link key={jam.id} href={`/jams/${jam.slug}`} className={styles.jam}>
                <Icon name="flag" size={15} />
                <span>
                  <b>{jam.name}</b>
                  <small>{jam.description}</small>
                </span>
                <time dateTime={new Date(jam.endsAt).toISOString()}>Ends {formatDate(jam.endsAt)}</time>
              </Link>
            ))}
          </div>
          <Link href="/jams" className={styles.allJams}>
            View all jams
          </Link>
        </section>
      ) : null}
    </main>
  );
}
