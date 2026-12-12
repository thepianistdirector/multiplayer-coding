import { TaskPublicationStatus } from './TaskPublicationStatus';
import { listedQuestStatus, taskWorkStatus } from '../../lib/task-work-status';
import { categoryLabel } from '../../lib/quest-board';
import type { ReactNode } from 'react';
import Link from 'next/link';
import type {
  MemberSummary,
  Project,
  ProjectRoadmap,
  TaskSummary,
} from '@multiplayer/server';
import { Avatar } from './Avatar';
import { GeneratedCover, generatedCover } from './GeneratedCover';
import { HumanRoadmap, type HumanRoadmapPlan } from './HumanRoadmap';
import { InlineMarkdown, PlainMarkdown, parseBlocks } from './PlainMarkdown';
import { PullSummary } from './PullSummary';
import { PlanMeter } from './PlanMeter';
import { ProjectProgress, type ProgressSummary } from './ProjectProgress';
import { planProgress } from '../../lib/plan-progress';
import { ProjectMediaGallery } from './ProjectMediaGallery';
import { StatusDot, StatusTag, Tag } from './Tag';
import { mediaPreviewUrl, type ProjectMedia } from '../../lib/project-media-form';
import {
  REPOSITORY_NOT_RECORDED,
  humanize,
  isMaintainerRole,
  isOpenTask,
  isPublicProject,
  kindLabel,
  licenseLabel,
  plural,
  roleLabel,
  roleRank,
  visibilityLabel,
} from './labels';
import { firstStoryParagraph } from '../../lib/campaign-discovery';
import styles from './CampaignProject.module.css';
import { RepositoryName } from './RepositoryName';

/** One saved story section from the campaign content read: a heading and its Markdown body, in stored order. */
export type StorySection = { heading: string; bodyMarkdown: string };

/*
 * Rendered width of the hero cover, derived from CampaignProject.module.css.
 * Page content = min(1280px, 100vw) − 84px (−48px at ≤900px, −32px at ≤650px).
 * Above 900px the cover is the 0.85fr column of a 1.15fr / 0.85fr grid whose
 * column gap is clamp(28px, 5vw, 64px): 0.425 × (content − 5vw), capped at
 * 0.425 × 1132px at 1280px and up. The cover box has a 1px border each side, so
 * the picture is 2px narrower. Below 900px it spans the full content width.
 * The breakpoints use `not (max-width: …)` so they flip at exactly the same
 * width as the stylesheet's max-width queries, also at fractional (zoomed) widths.
 */
const HERO_COVER_SIZES =
  '(min-width: 1280px) 479.1px, not (max-width: 900px) calc(40.375vw - 37.7px), not (max-width: 650px) calc(100vw - 50px), calc(100vw - 34px)';

/**
 * The project page: the story, then the roadmap, then the open quests. Every public project
 * uses this layout, whatever its kind or license; those stay separate facts in the hero tags
 * and the fact sheet. Saved repository and license observations are shown
 * separately. Nothing here is inferred from slug, kind, declared license or task
 * repository IDs. Unlisted and private projects a member can open use the same
 * layout with plain wording and without the public-only sections.
 *
 * Contribution paths link only to places that exist today. A public project's
 * task links open the public task page, where the saved Markdown brief can be
 * downloaded; unlisted and private projects keep their workspace task pages. The
 * brief is saved instructions only; published waves and model instructions do not
 * prove execution.
 *
 * When the maintainers saved images, the first is the hero cover with its own
 * alt text and caption, and the rest follow the story as a plain gallery. They
 * are shown as what they are: uploaded images, a concept reference where marked,
 * never a generated cover or a screenshot. Without saved images the page keeps
 * only the prepared reference image, if there is one.
 * The story text may also place any of the saved images in its body with an
 * image marker; the same scoped list is handed to the Markdown renderer for
 * that, and an image placed in the body still appears in the gallery as saved.
 */
export function CampaignProject({
  repository,
  project,
  tasks,
  availableTaskIds = [],
  members,
  storySections,
  relatedLinks,
  membershipLabel,
  actions,
  joinHint,
  images = [],
  publishedProgress,
  asOf = null,
  roadmap = null,
  plans = [],
}: {
  project: Project;
  /** The saved long-term roadmap, if any. */
  roadmap?: ProjectRoadmap | null;
  /** Published plans whose quests the roadmap lists by wave. */
  plans?: HumanRoadmapPlan[];
  /**
   * Canonical published-plan progress from the public route. When present it replaces
   * the task-list meter in the snapshot; owner-visible tasks never stand in for it.
   */
  publishedProgress?: ProgressSummary;
  /** The server read time keeps review waits stable through hydration. */
  asOf?: number | null;
  repository?: { htmlUrl: string; fullName: string; licenseSpdx: string | null } | null;
  /** The saved gallery in its order, first image as cover; empty or omitted when none is saved. */
  images?: ProjectMedia[];
  tasks: TaskSummary[];
  availableTaskIds?: readonly string[];
  members: MemberSummary[];
  /** Saved full story (stage, vision, milestone, roles, proposed waves), or null when none is saved. */
  storySections: readonly StorySection[] | null;
  relatedLinks?: readonly { label: string; url: string }[] | null;
  membershipLabel: string | null;
  actions: ReactNode;
  joinHint: string | null;
}) {
  const isPublic = isPublicProject(project);
  // "Open" is every quest not DONE or CANCELLED; each row says its own state.
  const openTasks = tasks.filter((task) => isOpenTask(task.status));
  const closedTasks = tasks.length - openTasks.length;
  const available = new Set(availableTaskIds);
  // A quest listed in a roadmap wave is not listed again below it.
  const inWaves = new Set(plans.flatMap((plan) => plan.quests.map((quest) => quest.taskId)));
  const otherTasks = openTasks.filter((task) => !inWaves.has(task.id));
  const hasWaves = plans.some(({ header, quests }) => header.waves.length || header.unassignedProgress.total || header.taskCount || quests.length);
  const maintainers = members
    .filter((member) => isMaintainerRole(member.role))
    .sort((a, b) => roleRank(a.role) - roleRank(b.role));
  const description = parseBlocks(project.descriptionMarkdown, project.name);
  // Saved story sections, in stored order, skipping any that are blank in both fields.
  // When at least one exists it is the full story; otherwise the description stands.
  // Text is rendered as saved: a "Proposed wave" section is a plan, not a schedule.
  const sections = (storySections ?? []).filter(
    (section) => section.heading.trim().length > 0 || section.bodyMarkdown.trim().length > 0,
  );
  // A description that is one paragraph repeating the tagline above it is not a story yet.
  const [opening, ...rest] = description;
  const repeatsTagline = rest.length === 0 && opening?.kind === 'paragraph' && opening.text.trim() === project.tagline.trim();
  const hasStory = sections.length > 0 || (opening !== undefined && !repeatsTagline);
  // First saved paragraph of the description, shown in the hero so the project is
  // understood before the first screen ends. The full story follows below.
  const storyExcerpt = firstStoryParagraph(project.descriptionMarkdown, project.tagline);
  // A saved gallery's first image is the cover. Otherwise the prepared projects show their labelled
  // concept art. A project with neither has no cover: its name and actions come first.
  const uploadedCover = images[0] ?? null;
  const moreImages = images.length > 1;
  const cover = uploadedCover ? null : generatedCover(project.slug);
  const linked = isPublic ? publishedProgress?.linkedPulls : null;
  const tasksHref = `/projects/${project.slug}/quests`;
  const taskHref = (taskId: string) => `${tasksHref}/${taskId}`;

  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.tags}>
            {isPublic ? null : <Tag tone="muted">{visibilityLabel(project.visibility)}</Tag>}
            <Tag dot={false}>{kindLabel(project.kind)}</Tag>
          </div>
          <h1>{project.name}</h1>
          <p className={styles.tagline}>{project.tagline}</p>
          {storyExcerpt !== project.tagline ? <p className={styles.heroStory}><InlineMarkdown text={storyExcerpt} /></p> : null}
          {actions ? <div className={styles.actions}>{actions}</div> : null}
          {membershipLabel ? <p className={styles.membership}>{membershipLabel}</p> : null}
          {joinHint ? <p className={styles.joinHint}>{joinHint}</p> : null}
        </div>

        {uploadedCover || cover ? (
          <div className={styles.heroArt}>
            {uploadedCover ? (
              <a
                href={mediaPreviewUrl(uploadedCover.id)}
                target="_blank"
                rel="noreferrer"
                className={styles.heroCover}
                style={{ display: 'block' }}
                aria-label={`Open the cover image at full size in a new tab: ${uploadedCover.altText}`}
              >
                <img
                  src={mediaPreviewUrl(uploadedCover.id)}
                  alt={uploadedCover.altText}
                  style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
                  loading="eager"
                  decoding="async"
                />
              </a>
            ) : (
              <div className={styles.heroCover}>
                {cover ? <GeneratedCover cover={cover} priority sizes={HERO_COVER_SIZES} /> : null}
              </div>
            )}
            {uploadedCover && (uploadedCover.isReference || uploadedCover.caption.trim()) ? (
              <p className={styles.heroCaption}>
                {uploadedCover.isReference ? <Tag tone="muted" dot={false}>Reference</Tag> : null}
                {uploadedCover.caption.trim() ? <span>{uploadedCover.caption}</span> : null}
              </p>
            ) : null}
          </div>
        ) : null}

        <aside className={styles.snapshot} aria-label="Plan progress">
          <div className={styles.comparison}>
            <div className={styles.scopeColumn}>
              {publishedProgress ? (
                <ProjectProgress summary={publishedProgress} heading="Project progress" />
              ) : (
                <PlanMeter plan={planProgress(tasks)} size="lg" />
              )}
              <dl>
                <div>
                  <dt>Members</dt>
                  <dd>{members.length}</dd>
                </div>
                {available.size > 0 ? (
                  <div>
                    <dt>Ready to claim</dt>
                    <dd><Link href={`${tasksHref}?available=1`} aria-label={`${available.size} ready to claim`}>{available.size}</Link></dd>
                  </div>
                ) : null}
              </dl>
            </div>
            {linked ? (
              <section className={styles.linked} id="linked-pull-requests" tabIndex={-1} aria-labelledby="pull-count">
                <div className={styles.pullHead}>
                  <h2 id="pull-count">{linked.total ? plural(linked.total, 'linked PR') : 'No linked PRs'}</h2>
                  {linked.total ? <span>Across {plural(linked.quests, 'quest')}</span> : null}
                </div>
                {linked.total > 0 ? <PullSummary activity={linked} asOf={asOf} /> : null}
                <p>
                  Only pull requests linked to current quests count here. Quests can predate the published plan.
                  {repository ? <> <a href={`${repository.htmlUrl}/pulls`} rel="noreferrer">Browse repository PRs on GitHub</a></> : null}
                </p>
              </section>
            ) : null}
          </div>
        </aside>
      </header>

      {roadmap || hasWaves || sections.length > 1 ? (
        <nav aria-label="On this project page" className={styles.jumps}>
          {hasStory ? <a href="#story-title">{isPublic ? 'Story' : 'About'}</a> : null}
          {roadmap ? <a href="#roadmap-vision">Vision</a> : null}
          {roadmap?.horizons.length ? <a href="#roadmap-horizons">Goals</a> : null}
          {roadmap?.quarters.length ? <a href="#roadmap-quarters">Quarters</a> : null}
          {hasWaves ? <a href="#roadmap-waves">Waves</a> : null}
          {otherTasks.length > 0 ? <a href="#activity-title">Open quests</a> : null}
          <a href="#project-details">Project details</a>
        </nav>
      ) : null}
      <div className={styles.layout}>
        <div className={styles.mainColumn}>
          {hasStory ? (
            <section className={styles.story} aria-labelledby="story-title">
              <div className={styles.sectionHeading}>
                <div>
                  <h2 id="story-title">{isPublic ? 'The story' : 'About this project'}</h2>
                </div>
              </div>
              {sections.length > 0 ? (
                <div className={styles.storySections}>
                  {sections.map((section, index) => (
                    <section key={`${index}:${section.heading}`} className={styles.storySection}>
                      {section.heading.trim() ? <h3>{section.heading}</h3> : null}
                      {section.bodyMarkdown.trim() ? <PlainMarkdown source={section.bodyMarkdown} images={images} /> : null}
                    </section>
                  ))}
                </div>
              ) : (
                <PlainMarkdown source={project.descriptionMarkdown} skipHeading={project.name} images={images} />
              )}
            </section>
          ) : null}

          <HumanRoadmap roadmap={roadmap} plans={plans} projectSlug={project.slug} available={available} />

          {inWaves.size > 0 && otherTasks.length === 0 ? null : (
          <section className={styles.activity} aria-labelledby="activity-title">
            <div className={styles.sectionHeading}>
              <div>
                <h2 id="activity-title">{inWaves.size > 0 ? 'Other open quests' : 'Open quests'}</h2>
              </div>
            </div>

            <div className={styles.activityBlock}>
              <div className={styles.blockHead}>
                <span>{plural(otherTasks.length, 'quest')}</span>
                <Link href={tasksHref}>All quests</Link>
              </div>
              {otherTasks.length > 0 ? (
                <ul className={styles.rows}>
                  {otherTasks.map((task) => {
                    const workStatus = listedQuestStatus(taskWorkStatus(task.status, task.publication), available.has(task.id));
                    return (
                      <li key={task.id}>
                        <StatusDot kind="task" status={workStatus} />
                        <div>
                          <Link href={taskHref(task.id)}>{task.title}</Link>
                          <TaskPublicationStatus publication={task.publication ?? null} draftLabel={workStatus !== 'DRAFT'} />
                          <p>{plural(task.acceptanceCriteria.length, 'criterion', 'criteria')}</p>
                        </div>
                        <StatusTag kind="task" status={workStatus} />
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.emptyLine}>
                  {closedTasks > 0
                    ? `${plural(closedTasks, 'quest')} completed or cancelled.`
                    : 'No quests yet.'}
                </p>
              )}
            </div>

          </section>
          )}

          {moreImages ? (
            <section aria-labelledby="images-title">
              <div className={styles.sectionHeading}>
                <div>
                  <h2 id="images-title">More images</h2>
                </div>
              </div>
              <ProjectMediaGallery images={images} projectName={project.name} omitCover />
            </section>
          ) : null}
        </div>

        <aside className={styles.sideColumn} id="project-details" aria-label="Project details">
          {relatedLinks?.length ? <section className={styles.factSheet} aria-labelledby="related-links-title">
            <h2 id="related-links-title">Related links</h2>
            <ul className="grid min-w-0 gap-3 text-sm">
              {relatedLinks.map((link, index) => <li key={`${index}:${link.url}`} className="min-w-0"><a className="inline-block underline underline-offset-4 decoration-[var(--text-muted)] [overflow-wrap:anywhere] hover:text-[var(--accent-primary)] hover:decoration-[var(--accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]" href={link.url} rel="noreferrer">{link.label}</a></li>)}
            </ul>
          </section> : null}
          <section className={styles.factSheet}>
            <h2>Project facts</h2>
            <dl>
              <div>
                <dt>Visibility</dt>
                <dd>{visibilityLabel(project.visibility)}</dd>
              </div>
              <div>
                <dt>Kind</dt>
                <dd>{kindLabel(project.kind)}</dd>
              </div>
              <div>
                <dt>License</dt>
                <dd>{licenseLabel(project.licenseSpdx)}</dd>
              </div>
              {isPublic ? (
                <>
                  <div>
                    <dt>Public repository</dt>
                    <dd>{repository ? <a href={repository.htmlUrl} className="break-words underline underline-offset-4 hover:text-[var(--accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"><RepositoryName fullName={repository.fullName} /></a> : REPOSITORY_NOT_RECORDED}</dd>
                  </div>
                  {repository ? <div>
                    <dt>Repository license</dt>
                    <dd>{repository.licenseSpdx ?? 'Not detected'}</dd>
                  </div> : null}
                </>
              ) : null}
              <div>
                <dt>Category</dt>
                <dd>{project.category ? categoryLabel(project.category) : 'Not set'}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{humanize(project.status)}</dd>
              </div>
            </dl>
          </section>

          <section className={styles.people} aria-labelledby="people-title">
            <div className={styles.sideHead}>
              <h2 id="people-title">Maintainers</h2>
              <Link href={`/projects/${project.slug}/members`}>All members</Link>
            </div>
            {maintainers.length > 0 ? (
              <ul>
                {maintainers.slice(0, 6).map((member) => (
                  <li key={member.userId}>
                    <Avatar name={member.displayName} />
                    <span>
                      <b>{member.displayName}</b>
                      <small>{roleLabel(member.role)}</small>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No maintainers are listed.</p>
            )}
            {members.length > maintainers.length ? (
              <p className={styles.morePeople}>{plural(members.length - maintainers.length, 'more member')}.</p>
            ) : null}
          </section>

        </aside>
      </div>
    </main>
  );
}
