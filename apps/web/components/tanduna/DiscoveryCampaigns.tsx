import React from 'react';
import Link from 'next/link';
import type { Project, ProjectActivity } from '@multiplayer/server';
import { initials } from './Avatar';
import { DiscoveryProjectCover, type DiscoveryMedia } from './DiscoveryProjectCover';
import { categoryLabel } from '../../lib/quest-board';
import { DisclosureMenu } from './DisclosureMenu';
import { Empty } from './Empty';
import { GeneratedCover, generatedCover } from './GeneratedCover';
import { Icon } from './Icon';
import { PlanMeter } from './PlanMeter';
import type { ProgressSummary } from './ProjectProgress';
import { Tag } from './Tag';
import { exploreHref, orderedProjects, type ExploreFilters } from '../../lib/campaign-discovery';
import type { PlanProgress } from '../../lib/plan-progress';
import { kindLabel, plural, visibilityLabel } from './labels';
import styles from './DiscoveryCampaigns.module.css';

type CardProject = Pick<Project, 'id' | 'slug' | 'name' | 'tagline' | 'category' | 'kind' | 'licenseSpdx'>;
type OtherProject = Pick<Project, 'id' | 'slug' | 'name' | 'tagline' | 'category' | 'kind' | 'visibility'>;
type CardSummary = Pick<ProgressSummary, 'waves' | 'originalTaskCount'> & {
  progress: Pick<ProgressSummary['progress'], 'total' | 'done' | 'active' | 'blocked'>;
  linkedPulls?: Pick<NonNullable<ProgressSummary['linkedPulls']>, 'total' | 'open' | 'closed' | 'merged'>;
};

/*
 * Covers. A project whose maintainers saved images shows the first of them, with their own alt text and
 * caption, marked as a concept reference only when they marked it so (see DiscoveryProjectCover). Without
 * one, the prepared projects show their labelled concept art (an exact slug map in GeneratedCover). Every
 * other project's card shows its initials: nothing drawn that could pass for a screenshot.
 */
function ProjectInitials({ name }: { name: string }) {
  return (
    <span className={styles.initials} data-cover="initials" aria-hidden="true">
      {initials(name)}
    </span>
  );
}

/*
 * Rendered widths of a reference cover in each Explore frame, derived from
 * DiscoveryCampaigns.module.css so the browser fetches the smallest sufficient
 * candidate. Page content (the header's edges) = 1280px from 1344px, 100vw − 64px from
 * 768px, 100vw − 40px below. The constants take off 1px of frame border each
 * side; the card border (1.5px) is wider, so those overstate by 1–2px;
 * other-space cards have a 1px border and match exactly. The column breakpoints
 * use `not (max-width: …)` so they flip at exactly the same width as the
 * stylesheet's max-width queries, also at fractional (zoomed) viewport widths.
 *
 * Cards: 3 columns with 16px gaps above 1024px, 2 above 680px, 1 at or below.
 * Single-column cards use thumbnails except when showing an uploaded caption.
 * Other spaces: same columns with 12px gaps.
 */
const CARD_COLUMNS =
  '(min-width: 1344px) 414px, not (max-width: 1024px) calc(33.334vw - 34px), (min-width: 768px) calc(50vw - 42px), not (max-width: 680px) calc(50vw - 30px)';
const CARD_COVER_SIZES = `${CARD_COLUMNS}, (max-width: 359px) 96px, 116px`;
const CAPTIONED_SIZES = `${CARD_COLUMNS}, calc(100vw - 42px)`;
const OTHER_COVER_SIZES =
  '(min-width: 1344px) 416.67px, not (max-width: 1024px) calc(33.334vw - 31.33px), (min-width: 768px) calc(50vw - 40px), not (max-width: 680px) calc(50vw - 28px), calc(100vw - 42px)';

/**
 * One project's cover: the saved image when the maintainers chose one, else the
 * reference image when the slug has one, else the project's initials. The saved
 * image falls back to that same art if it cannot be served. `priority` loads
 * the picture eagerly for the first card. `sizes` is the rendered width of
 * this frame per breakpoint, for the reference image's candidates.
 */
function ProjectCover({
  project,
  media = null,
  priority = false,
  showCaption = false,
  sizes,
}: {
  project: Pick<Project, 'slug' | 'name'>;
  /** The first saved image, when the page supplied one for this project. */
  media?: DiscoveryMedia | null;
  priority?: boolean;
  showCaption?: boolean;
  sizes: string;
}) {
  const cover = generatedCover(project.slug);
  const art = cover ? (
    <GeneratedCover cover={cover} priority={priority} sizes={sizes} />
  ) : (
    <ProjectInitials name={project.name} />
  );
  // Keyed by media id so a cover that failed earlier is tried again when it comes back after another one.
  if (media) return <DiscoveryProjectCover key={media.id} media={media} priority={priority} showCaption={showCaption} fallback={art} />;
  return art;
}

/**
 * The cover link is decorative when it only repeats the concept art or the initials,
 * and it is never a tab stop; the title link is the keyboard route. When the
 * maintainers chose a cover, its alt text, caption, reference label and any
 * unavailable status are their words, so the link stays in the reading order
 * for assistive technology.
 */
function coverLinkA11y(media: DiscoveryMedia | null): { 'aria-hidden'?: 'true'; tabIndex: -1 } {
  return media ? { tabIndex: -1 } : { 'aria-hidden': 'true', tabIndex: -1 };
}

/** The declared SPDX identifier, or the plain fact that none was declared. Never inferred from kind or visibility. */
function declaredLicense(licenseSpdx: string | null): string {
  return licenseSpdx ?? 'License not declared';
}

/** The actual kind first, then the saved free-text category when there is one: "Open source · Games". */
function kindAndCategory(project: Pick<Project, 'kind' | 'category'>): string {
  const kind = kindLabel(project.kind);
  return project.category ? `${kind} · ${categoryLabel(project.category)}` : kind;
}

/**
 * A card's progress line: the small plan meter and, when the project has waves
 * with current scope, the waves-complete count (named waves with noncancelled
 * current tasks; the frozen all-wave overview is a separate view). Every figure
 * is projected from the canonical
 * published-scope summary root supplied; `open` is the rest of the current scope
 * (not started or blocked). This meter never infers progress from the current task page.
 */
function CardProgress({ summary, size }: { summary: CardSummary; size: 'sm' | 'md' }) {
  const { progress, waves } = summary;
  const plan: PlanProgress = {
    done: progress.done,
    active: progress.active,
    open: Math.max(0, progress.total - progress.done - progress.active),
    total: progress.total,
  };
  const breakdown = (
    <>
      <PlanMeter plan={plan} size={size} originalTotal={summary.originalTaskCount} />
      {waves.total > 0 ? (
        <p className={styles.cardWaves}>{waves.done} of {plural(waves.total, 'wave')} complete</p>
      ) : null}
    </>
  );
  // Before the first delivery the percentage and both completion counts are
  // zero. Keep all three within one tap, and surface work underway first.
  if (plan.total > 0 && !plan.done && !summary.originalTaskCount) {
    return (
      <details className={styles.cardProgress}>
        <summary className={styles.scope}>
          <strong>{plural(plan.total, 'quest')}</strong>
          {plan.active ? <span>{plan.active} in progress</span> : null}
          {progress.blocked ? <span>{progress.blocked} blocked</span> : null}
          <span className="sr-only">Progress breakdown</span>
          <Icon name="chevron-down" size={15} />
        </summary>
        {breakdown}
      </details>
    );
  }
  return <div className={styles.cardProgress}>{breakdown}</div>;
}

/** A project may have additional repository work with no confirmed quest link. */
function CardPulls({ project, summary }: { project: CardProject; summary: CardSummary | null }) {
  const links = summary?.linkedPulls;
  if (!links) return null;
  const { total, open, closed, merged } = links;
  if (!total) return <p className={styles.noLinks}>No linked PRs</p>;
  return (
    <Link href={`/projects/${project.slug}#linked-pull-requests`} className={styles.cardPulls} prefetch={false}>
      <strong>{plural(total, 'linked PR')}<span className="sr-only"> for {project.name}</span></strong>
      {open ? <span>{open} open</span> : null}
      {merged ? <span>{merged} merged</span> : null}
      {closed ? <span>{closed} closed<span className="sr-only"> without merge</span></span> : null}
      <Icon name="arrow-right" size={14} />
    </Link>
  );
}

const ACTIVITY_LABELS: Record<ProjectActivity['kind'], string> = {
  added: 'Quest added',
  claimed: 'Claimed',
  review: 'Pull request opened',
  passed: 'Gauntlet passed',
  merged: 'Merged',
  completed: 'Marked done',
};

const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "today", "2 days ago", "last month". */
function timeAgo(at: number, now: number): string {
  const days = Math.max(0, Math.floor((now - at) / 86_400_000));
  if (days < 30) return relativeTime.format(-days, 'day');
  if (days < 365) return relativeTime.format(-Math.floor(days / 30), 'month');
  return relativeTime.format(-Math.floor(days / 365), 'year');
}

/** The last thing that happened on one of the project's quests, or that nothing has yet. */
function CardActivity({ slug, activity, now }: { slug: string; activity: ProjectActivity | null; now: number }) {
  if (!activity) return <p className={styles.cardActivity}>No activity yet</p>;
  return (
    <p className={styles.cardActivity}>
      <strong>{`${ACTIVITY_LABELS[activity.kind]} ${timeAgo(activity.at, now)}`}</strong>
      <Link href={`/projects/${slug}/quests/${activity.taskId}`} prefetch={false}>{activity.questTitle}</Link>
    </p>
  );
}

export type ProjectCardEntry = {
  project: CardProject;
  cover: DiscoveryMedia | null;
  progress: CardSummary | null;
  available: number | null;
  activity: ProjectActivity | null;
};

/**
 * Public project cards, the same on Projects and on the home page. `priorityFirst` loads the
 * first cover eagerly, for a grid at the top of its page.
 */
export function ProjectGrid({
  entries,
  now,
  priorityFirst = false,
  showCaption = false,
}: {
  entries: ProjectCardEntry[];
  /** The time the activity ages are counted from. */
  now: number;
  priorityFirst?: boolean;
  showCaption?: boolean;
}) {
  return (
    <div className={styles.grid}>
      {entries.map(({ project, cover, progress, activity, available }, index) => (
        <article key={project.id} className={styles.card}>
          <div className={styles.cardIntro} data-caption={Boolean(showCaption && cover?.caption?.trim())}>
            <Link href={`/projects/${project.slug}`} className={styles.cardCover} {...coverLinkA11y(cover)} prefetch={false}>
              <ProjectCover
                project={project}
                media={cover}
                priority={priorityFirst && index === 0}
                showCaption={showCaption}
                sizes={showCaption && cover?.caption?.trim() ? CAPTIONED_SIZES : CARD_COVER_SIZES}
              />
            </Link>
            <div className={styles.cardName}>
              <p className={styles.cardMeta}>
                <span>{kindAndCategory(project)}</span>
                <span>{declaredLicense(project.licenseSpdx)}</span>
              </p>
              <h3>
                <Link href={`/projects/${project.slug}`}>{project.name}</Link>
              </h3>
            </div>
          </div>
          <div className={styles.cardBody}>
            <p className={styles.cardTagline}>{project.tagline}</p>
            {progress && progress.progress.total > 0 ? <CardProgress summary={progress} size="sm" /> : null}
            <CardPulls project={project} summary={progress} />
            <CardActivity slug={project.slug} activity={activity} now={now} />
            <div className={styles.cardLinks}>
              <Link href={`/projects/${project.slug}/quests`} className={styles.questLink} aria-label={`View quests for ${project.name}`}>
                View quests
              </Link>
              {available !== null && available > 0 ? (
                <Link
                  href={`/projects/${project.slug}/quests?available=1`}
                  prefetch={false}
                  className={styles.readyLink}
                  aria-label={`${plural(available, 'ready quest')} for ${project.name}`}
                >
                  {available} ready <Icon name="arrow-right" size={15} />
                </Link>
              ) : available === 0 ? <span className={styles.noneReady}>0 ready</span> : null}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

/**
 * Public discovery. Every PUBLIC project is listed; the records shown here carry
 * no observed repository or license evidence, so no card, count or label calls a
 * project an active campaign.
 */
export function DiscoveryCampaigns({
  publicProjects,
  otherProjects,
  ordered = false,
  kinds,
  categories,
  filters,
  viewer,
  covers = {},
  progressByProject = {},
  activityByProject = {},
  availableByProject = {},
  now = Date.now(),
}: {
  /** Every PUBLIC result, independent of kind and license. None is a token campaign. */
  publicProjects: CardProject[];
  /** The server fixes the collation order before the browser receives the results. */
  ordered?: boolean;
  /** Viewer-visible results that are not public (unlisted, private), shown with their actual labels. */
  otherProjects: OtherProject[];
  kinds: string[];
  categories: string[];
  filters: ExploreFilters;
  viewer: boolean;
  /** The first saved image per project id, as the page read it; null or absent means no saved cover. */
  covers?: Record<string, DiscoveryMedia | null>;
  /**
   * Canonical published-scope progress per project id, as the page read it. Null or
   * absent means unknown: the card then shows no progress, never zero or complete.
   */
  progressByProject?: Record<string, CardSummary | null>;
  /** The latest quest event per public project id; absent means nothing has happened yet. */
  activityByProject?: Record<string, ProjectActivity | null>;
  /** Zero means none ready. A missing count is unknown. */
  availableByProject?: Record<string, number | null>;
  /** The time the activity ages are counted from. */
  now?: number;
}) {
  const coverFor = (project: Pick<Project, 'id'>): DiscoveryMedia | null =>
    Object.prototype.hasOwnProperty.call(covers, project.id) ? (covers[project.id] ?? null) : null;
  const progressFor = (project: Pick<Project, 'id'>): CardSummary | null =>
    Object.hasOwn(progressByProject, project.id) ? (progressByProject[project.id] ?? null) : null;
  const filtered = Boolean(filters.q || filters.kind || filters.category);
  // Don't add two sets of filters that each select the entire catalogue.
  const showKinds = kinds.length > 1 || Boolean(filters.kind);
  const showCategories = categories.length > 1 || Boolean(filters.category) ||
    (categories.length === 1 && [...publicProjects, ...otherProjects].some((project) => !project.category));
  const resultCount = publicProjects.length + otherProjects.length;
  const activityFor = (project: Pick<Project, 'id'>): ProjectActivity | null =>
    Object.hasOwn(activityByProject, project.id) ? (activityByProject[project.id] ?? null) : null;
  const named = filters.sort === 'name';
  const clearHref = named ? exploreHref({ sort: 'name' }) : '/projects';
  const listed = ordered ? publicProjects : orderedProjects(publicProjects, activityByProject, filters.sort);

  return (
    <main className={styles.page}>
      <header className={styles.masthead}>
        <div className={styles.mastheadCopy}>
          <h1>Projects</h1>
          <p>Find a roadmap and a way to help.</p>
        </div>
        <form action="/projects" method="get" role="search" className={styles.search}>
          <label htmlFor="explore-q" className="sr-only">
            Find a project
          </label>
          <div className={`td-search ${styles.searchField}`}>
            <Icon name="search" size={15} />
            <input
              key={filters.q}
              id="explore-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              placeholder="Name, tagline or slug"
              autoComplete="off"
              className="td-input"
            />
          </div>
          {named ? <input type="hidden" name="sort" value="name" /> : null}
          {filters.kind ? <input type="hidden" name="kind" value={filters.kind} /> : null}
          {filters.category ? <input type="hidden" name="category" value={filters.category} /> : null}
          <button type="submit" className="td-btn td-btn-primary">
            <Icon name="search" size={17} />
            <span>Search</span>
          </button>
        </form>
        {viewer ? (
          <Link href="/new" className={`td-btn td-btn-primary ${styles.start}`}>
            Start a project
          </Link>
        ) : null}
      </header>

      <section id="campaigns" className={styles.gridSection} aria-labelledby="campaign-title">
        <div className={styles.sectionHead}>
          <div className={styles.resultHeading}>
            <h2 id="campaign-title">{filters.kind ? `${kindLabel(filters.kind)} projects` : 'Public projects'}</h2>
            <span>{otherProjects.length ? `${plural(resultCount, 'result')} in total` : resultCount}</span>
          </div>
          {showKinds || showCategories || filtered ? (
            <section className={styles.browse} aria-labelledby="browse-title">
              <h2 id="browse-title" className="sr-only">
                Filter projects
              </h2>
              <div className={styles.filterBar}>
                {showKinds || showCategories ? (
                  <DisclosureMenu
                    label={<>Filter projects <Icon name="chevron-down" size={14} /></>}
                    className={`td-menu ${styles.filterMenu}`}
                    panelClassName={styles.filters ?? 'td-menu-panel'}
                  >
                    {showKinds ? <nav aria-label="Filter by project kind" className={styles.chips}>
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
                    </nav> : null}
                    {showCategories ? (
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
                            {categoryLabel(item)}
                          </Link>
                        ))}
                      </nav>
                    ) : null}
                  </DisclosureMenu>
                ) : null}
                {filters.kind && kinds.includes(filters.kind) ? <span>{kindLabel(filters.kind)}</span> : null}
                {filters.category ? <span>{categoryLabel(filters.category)}</span> : null}
                {filtered ? (
                  <Link href={clearHref} className={styles.clear}>
                    Clear filters
                  </Link>
                ) : null}
              </div>
            </section>
          ) : null}
          {listed.length > 1 ? (
            <nav className={styles.order} aria-label="Sort public projects">
              <Link href={exploreHref({ ...filters, sort: 'activity' })} scroll={false} aria-current={named ? undefined : 'page'}>Recent activity</Link>
              <Link href={exploreHref({ ...filters, sort: 'name' })} scroll={false} aria-current={named ? 'page' : undefined}>Name A–Z</Link>
            </nav>
          ) : null}
          {!named && listed.length > 1 ? (
            <p className={styles.orderHint}>Latest quest, claim, pull request, Gauntlet pass or merge first. Ties go by name.</p>
          ) : null}
        </div>

        {listed.length > 0 ? (
          <ProjectGrid
            entries={listed.map((project) => ({
              project,
              cover: coverFor(project),
              progress: progressFor(project),
              activity: activityFor(project),
              available: Object.hasOwn(availableByProject, project.id) ? availableByProject[project.id] ?? null : null,
            }))}
            now={now}
            priorityFirst
          />
        ) : (
          <div className={styles.emptyResults}>
          <Empty
            title={filtered ? 'No public projects match.' : 'No public projects yet.'}
            body={filtered ? 'Try a shorter search or clear the filters.' : 'Projects with public visibility appear here.'}
            actions={
              filtered ? (
                <Link href={clearHref} className="td-btn td-btn-sm">
                  Clear filters
                </Link>
              ) : viewer ? (
                <Link href="/new" className="td-btn td-btn-sm">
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

    </main>
  );
}
