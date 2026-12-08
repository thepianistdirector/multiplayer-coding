import { DiscoveryNeeds } from './DiscoveryNeeds';
import { TaskPublicationStatus } from './TaskPublicationStatus';
import { taskWorkStatus } from '../../lib/task-work-status';
import type { ReactNode } from 'react';
import Link from 'next/link';
import type {
  ChannelSummary,
  NeedPage,
  ProjectNeedView,
  MemberSummary,
  Project,
  ProposalSummary,
  ReleaseSummary,
  ScopedProposalView,
  TaskSummary,
} from '@multiplayer/server';
import { Avatar } from './Avatar';
import { CampaignCapacityPreview } from './CampaignCapacityPreview';
import { ProjectScene, projectArt } from './DiscoveryCampaigns';
import { Empty } from './Empty';
import { GeneratedCover, generatedCover } from './GeneratedCover';
import { Icon } from './Icon';
import { InlineMarkdown, PlainMarkdown, markdownBodyText } from './PlainMarkdown';
import { PlanMeter } from './PlanMeter';
import { ProjectProgress, type ProgressSummary } from './ProjectProgress';
import { planProgress } from '../../lib/landing-campaigns';
import { ProjectMediaGallery } from './ProjectMediaGallery';
import { StatusDot, StatusTag, Tag } from './Tag';
import { mediaPreviewUrl, type ProjectMedia } from '../../lib/project-media-form';
import {
  CROWDFUNDING_STATE,
  REPOSITORY_NOT_RECORDED,
  humanize,
  isMaintainerRole,
  isOpenProposal,
  isOpenTask,
  isPublicProject,
  kindLabel,
  licenseLabel,
  plural,
  roleLabel,
  roleRank,
  visibilityLabel,
} from './labels';
import { capacitySlider, firstStoryParagraph } from '../../lib/campaign-discovery';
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
 * Public presentation of one project. Every public project uses this story-first
 * layout, whatever its kind or license; those stay separate facts in the hero tags
 * and the fact sheet. Token crowdfunding needs an open-source project with a
 * public GitHub repository. Saved repository and license observations are shown
 * separately; capacity pledging remains "In preparation". Nothing here is inferred from slug, kind, declared license or task
 * repository IDs. Unlisted and private projects a member can open use the same
 * layout with plain wording and without the public-only sections.
 *
 * Contribution paths link only to places that exist today: tasks, proposals,
 * channels, releases and the theoretical capacity preview. A public project's
 * task links open the public task page, where the saved Markdown brief can be
 * downloaded; unlisted and private projects keep their workspace task pages. The
 * brief is saved instructions only. Capacity pledges and local execution remain
 * upcoming; published waves and model instructions do not prove execution.
 *
 * When the maintainers saved images, the first is the hero cover with its own
 * alt text and caption, and the rest follow the story as a plain gallery. They
 * are shown as what they are: uploaded images, a concept reference where marked,
 * never a generated cover or a screenshot. Without saved images the page keeps
 * its earlier cover exactly: the prepared reference image or the decorative scene.
 * The story text may also place any of the saved images in its body with an
 * image marker; the same scoped list is handed to the Markdown renderer for
 * that, and an image placed in the body still appears in the gallery as saved.
 */
export function CampaignProject({
  repository,
  project,
  tasks,
  releases,
  proposals,
  members,
  channels,
  storySections,
  relatedLinks,
  capacityProposal,
  membershipLabel,
  actions,
  joinHint,
  images = [],
  publishedProgress,
  needs,
}: {
  project: Project;
  needs?: NeedPage<ProjectNeedView> | null;
  /**
   * Canonical published-plan progress from the public route. When present it replaces
   * the task-list meter in the snapshot; owner-visible tasks never stand in for it.
   */
  publishedProgress?: ProgressSummary;
  repository?: { htmlUrl: string; fullName: string; licenseSpdx: string | null } | null;
  /** The saved gallery in its order, first image as cover; empty or omitted when none is saved. */
  images?: ProjectMedia[];
  tasks: TaskSummary[];
  releases: ReleaseSummary[];
  proposals: ProposalSummary[];
  members: MemberSummary[];
  channels: ChannelSummary[];
  /** Saved full story (stage, vision, milestone, roles, proposed waves), or null when none is saved. */
  storySections: readonly StorySection[] | null;
  relatedLinks?: readonly { label: string; url: string }[] | null;
  capacityProposal: ScopedProposalView | null;
  membershipLabel: string | null;
  actions: ReactNode;
  joinHint: string | null;
}) {
  const isPublic = isPublicProject(project);
  const capacityAvailable = capacityProposal?.options.some((option) => capacitySlider(option.estimatedTokens) !== null) ?? false;
  // "Unfinished" is every task not DONE or CANCELLED. It includes BACKLOG, which is a
  // plan the maintainers have not marked ready. Unpublished drafts and submissions
  // are not offered as ready work, regardless of their underlying work status.
  const openTasks = tasks.filter((task) => isOpenTask(task.status));
  const closedTasks = tasks.length - openTasks.length;
  const readyTasks = openTasks.filter((task) => taskWorkStatus(task.status, task.publication) === 'READY');
  const unpublishedTasks = openTasks.filter((task) => task.publication?.state === 'DRAFT' || task.publication?.state === 'SUBMITTED');
  const backlogTasks = openTasks.filter((task) => taskWorkStatus(task.status, task.publication) === 'BACKLOG');
  const openProposals = [...proposals].reverse().filter((proposal) => isOpenProposal(proposal.status));
  const maintainers = members
    .filter((member) => isMaintainerRole(member.role))
    .sort((a, b) => roleRank(a.role) - roleRank(b.role));
  const hasStory = markdownBodyText(project.descriptionMarkdown, project.name).length > 0;
  // Saved story sections, in stored order, skipping any that are blank in both fields.
  // When at least one exists it is the full story; otherwise the description stands.
  // Text is rendered as saved: a "Proposed wave" section is a plan, not a schedule.
  const sections = (storySections ?? []).filter(
    (section) => section.heading.trim().length > 0 || section.bodyMarkdown.trim().length > 0,
  );
  // First saved paragraph of the description, shown in the hero so the project is
  // understood before the first screen ends. The full story stays in section 01.
  const storyExcerpt = firstStoryParagraph(project.descriptionMarkdown, project.tagline);
  // A saved gallery's first image is the cover. Otherwise the four prepared projects
  // show their AI-generated reference image (exact slug map, static asset) and every
  // other project keeps its decorative scene, exactly as before.
  const uploadedCover = images[0] ?? null;
  const moreImages = images.length > 1;
  const cover = uploadedCover ? null : generatedCover(project.slug);
  const art = uploadedCover || cover ? null : projectArt(project);
  const tasksHref = `/p/${project.slug}/tasks`;
  // Public projects open the public task page (with the brief download); other
  // projects keep the workspace task page. The list links stay on the workspace.
  const taskHref = (taskId: string) =>
    isPublic ? `/projects/${project.slug}/tasks/${taskId}` : `/p/${project.slug}/tasks/${taskId}`;
  const proposalsHref = `/p/${project.slug}/proposals`;
  // Section numbers follow what is actually rendered: a gallery beyond the cover adds
  // one section after the story, saved needs one more; public projects add help and capacity.
  const sectionOrder = [
    'story',
    ...(moreImages ? ['images'] : []),
    ...(needs ? ['needs'] : []),
    ...(isPublic ? ['help', 'capacity'] : []),
    'activity',
  ];
  const sectionNumber = (key: string) => String(sectionOrder.indexOf(key) + 1).padStart(2, '0');

  return (
    <main className={styles.page}>
      <nav aria-label="Breadcrumb" className={styles.crumbs}>
        <Link href="/explore">Explore</Link>
        <Icon name="chevron-right" size={12} />
        <span aria-current="page">{project.name}</span>
      </nav>

      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.tags}>
            {isPublic ? null : <Tag tone="muted">{visibilityLabel(project.visibility)}</Tag>}
            <Tag dot={false}>{kindLabel(project.kind)}</Tag>
            {isPublic ? <Tag tone="warning">{CROWDFUNDING_STATE}</Tag> : null}
          </div>
          <p className={styles.address}>tanduna / {project.slug}</p>
          <h1>{project.name}</h1>
          <p className={styles.tagline}>{project.tagline}</p>
          {storyExcerpt !== project.tagline ? <p className={styles.heroStory}><InlineMarkdown text={storyExcerpt} /></p> : null}
          <div className={styles.actions}>
            {actions}
            {isPublic && capacityProposal ? (
              <a href="#capacity-title" className="td-btn td-btn-ghost td-btn-lg">
                Read the open poll
              </a>
            ) : null}
          </div>
          {membershipLabel ? <p className={styles.membership}>{membershipLabel}</p> : null}
          {joinHint ? <p className={styles.joinHint}>{joinHint}</p> : null}
        </div>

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
              {cover ? <GeneratedCover cover={cover} priority sizes={HERO_COVER_SIZES} /> : art ? <ProjectScene {...art} /> : null}
            </div>
          )}
          {uploadedCover && (uploadedCover.isReference || uploadedCover.caption.trim()) ? (
            <p className={styles.heroCaption}>
              {uploadedCover.isReference ? <Tag tone="muted" dot={false}>Reference</Tag> : null}
              {uploadedCover.caption.trim() ? <span>{uploadedCover.caption}</span> : null}
            </p>
          ) : null}
        </div>

        <aside className={styles.snapshot} aria-label="Plan progress">
          {publishedProgress ? (
            <ProjectProgress summary={publishedProgress} href={`/projects/${project.slug}/roadmap`} heading="Project progress" />
          ) : (
            <PlanMeter plan={planProgress(tasks)} size="lg" />
          )}
          <dl>
            <div>
              <dt>Contributors</dt>
              <dd>{members.length}</dd>
            </div>
            <div>
              <dt>Open decisions</dt>
              <dd>{openProposals.length}</dd>
            </div>
            <div>
              <dt>Releases</dt>
              <dd>{releases.length}</dd>
            </div>
          </dl>
        </aside>
      </header>

      <div className={styles.layout}>
        <div className={styles.mainColumn}>
          <section className={styles.story} aria-labelledby="story-title">
            <div className={styles.sectionHeading}>
              <span>{sectionNumber('story')}</span>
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
            ) : hasStory ? (
              <PlainMarkdown source={project.descriptionMarkdown} skipHeading={project.name} images={images} />
            ) : (
              <p className={styles.storyFallback}>{project.tagline}</p>
            )}
          </section>

          {moreImages ? (
            <section aria-labelledby="images-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber('images')}</span>
                <div>
                  <h2 id="images-title">Images</h2>
                  <p>
                    {plural(images.length - 1, 'more image')} saved by the maintainers, after the cover above. Each is
                    described in its own words; a concept reference is marked as one.
                  </p>
                </div>
              </div>
              <ProjectMediaGallery images={images} projectName={project.name} omitCover />
            </section>
          ) : null}

          {needs ? (
            <section aria-labelledby="needs-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber('needs')}</span>
                <div>
                  <h2 id="needs-title">Open needs</h2>
                </div>
              </div>
              <div className={styles.needsBody}>
                {needs.items.length ? (
                  <DiscoveryNeeds needs={needs.items} slug={project.slug} />
                ) : (
                  <p className={styles.needsEmpty}>No open needs right now.</p>
                )}
                <Link className={styles.pathLink} href={`/p/${project.slug}/needs`}>
                  All project needs
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </section>
          ) : null}
          {isPublic ? (
            <section className={styles.help} aria-labelledby="help-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber('help')}</span>
                <div>
                  <h2 id="help-title">How to help</h2>
                </div>
              </div>
              <ul className={styles.paths}>
                <li className={styles.path}>
                  <h3>Take a task</h3>
                  <p>Pick a task, hand its brief to your coding agent, open a pull request.</p>
                  <Link href={tasksHref} className={styles.pathLink}>
                    {readyTasks.length > 0
                      ? `Browse ${plural(readyTasks.length, 'ready task')}`
                      : backlogTasks.length > 0
                        ? `Read ${plural(backlogTasks.length, 'planned task')}`
                        : 'See the task list'}
                    <Icon name="arrow-right" size={14} />
                  </Link>
                </li>
                <li className={styles.path}>
                  <h3>Steer the direction</h3>
                  <p>Discuss the alternatives, compare estimates and vote. Maintainers decide.</p>
                  <Link href={proposalsHref} className={styles.pathLink}>
                    {openProposals.length > 0
                      ? `Read ${plural(openProposals.length, 'open proposal')}`
                      : 'See proposals'}
                    <Icon name="arrow-right" size={14} />
                  </Link>
                </li>
                <li className={styles.path} data-planned="true">
                  <div className={styles.pathHead}>
                    <h3>Pledge agent capacity</h3>
                    <Tag tone="info">Soon</Tag>
                  </div>
                  <p>A work allowance backed by your own agent capacity.</p>
                </li>
              </ul>
            </section>
          ) : null}

          {isPublic ? (
            <section className={styles.capacity} aria-labelledby="capacity-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber('capacity')}</span>
                <div>
                  <h2 id="capacity-title">Next decision</h2>
                </div>
              </div>
              {capacityProposal ? (
                <div className={styles.capacityPanel}>
                  <div className={styles.proposalIntro}>
                    <div>
                      <StatusTag kind="proposal" status={capacityProposal.proposal.status} />
                      {capacityProposal.proposal.advisory ? <Tag tone="info">Recommendation recorded</Tag> : null}
                    </div>
                    <h3>{capacityProposal.proposal.title}</h3>
                    {capacityProposal.proposal.body.trim() ? <p>{capacityProposal.proposal.body}</p> : null}
                  </div>
                  {capacityAvailable ? (
                    <div className={styles.capacityPreview}>
                      <CampaignCapacityPreview
                        options={capacityProposal.options}
                        recommendation={capacityProposal.proposal.advisory}
                      />
                    </div>
                  ) : (
                    <ul className={styles.rows}>
                      {capacityProposal.options.map((option) => (
                        <li key={option.key}>
                          <StatusDot kind="proposal" status={capacityProposal.proposal.status} />
                          <div>
                            <b>{option.label}</b>
                            {option.explanation.trim() ? <p>{option.explanation}</p> : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link
                    href={`/p/${project.slug}/proposals/${capacityProposal.proposal.id}`}
                    className={styles.inlineLink}
                  >
                    Open the poll
                    <Icon name="arrow-right" size={14} />
                  </Link>
                </div>
              ) : (
                <Empty
                  title="No open poll yet."
                  actions={
                    <Link href={proposalsHref} className="td-btn td-btn-sm">
                      View proposals
                    </Link>
                  }
                />
              )}
            </section>
          ) : null}

          <section className={styles.activity} aria-labelledby="activity-title">
            <div className={styles.sectionHeading}>
              <span>{sectionNumber('activity')}</span>
              <div>
                <h2 id="activity-title">Activity</h2>
              </div>
            </div>

            <div className={styles.activityBlock}>
              <div className={styles.blockHead}>
                <h3>Open proposals</h3>
                <span>{openProposals.length}</span>
                <Link href={proposalsHref}>All proposals</Link>
              </div>
              {openProposals.length > 0 ? (
                <ul className={styles.rows}>
                  {openProposals.map((proposal) => (
                    <li key={proposal.id}>
                      <StatusDot kind="proposal" status={proposal.status} />
                      <div>
                        <Link href={`/p/${project.slug}/proposals/${proposal.id}`}>{proposal.title}</Link>
                        {proposal.body.trim() ? <p>{proposal.body}</p> : null}
                      </div>
                      <StatusTag kind="proposal" status={proposal.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptyLine}>Nothing open.</p>
              )}
            </div>

            <div className={styles.activityBlock}>
              <div className={styles.blockHead}>
                <h3>Open tasks</h3>
                <span>
                  {openTasks.length}
                  {openTasks.length > 0 ? ` · ${readyTasks.length} ready · ${backlogTasks.length} in backlog${unpublishedTasks.length ? ` · ${unpublishedTasks.length} awaiting publication` : ''}` : ''}
                </span>
                <Link href={tasksHref}>All tasks</Link>
              </div>
              {openTasks.length > 0 ? (
                <ul className={styles.rows}>
                  {openTasks.map((task) => {
                    const workStatus = taskWorkStatus(task.status, task.publication);
                    return (
                      <li key={task.id}>
                        <StatusDot kind="task" status={workStatus} />
                        <div>
                          <Link href={taskHref(task.id)}>{task.title}</Link>
                          <TaskPublicationStatus publication={task.publication ?? null} draftLabel={workStatus !== 'DRAFT'} />
                          <p>
                            {plural(task.acceptanceCriteria.length, 'criterion', 'criteria')} · rev {task.revision}
                          </p>
                        </div>
                        <StatusTag kind="task" status={workStatus} />
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.emptyLine}>
                  {closedTasks > 0
                    ? `${plural(closedTasks, 'task')} completed or cancelled.`
                    : 'No tasks yet.'}
                </p>
              )}
            </div>

            <div className={styles.activityBlock}>
              <div className={styles.blockHead}>
                <h3>Releases</h3>
                <span>{releases.length}</span>
                {releases.length > 0 ? <Link href={`/p/${project.slug}/releases`}>All releases</Link> : null}
              </div>
              {releases.length > 0 ? (
                <ul className={styles.rows}>
                  {releases.map((release) => (
                    <li key={release.id}>
                      <Icon name="tag" size={15} />
                      <div>
                        <Link href={`/projects/${project.slug}/releases/${release.id}`}>{release.title}</Link>
                        {release.body.trim() ? <p>{release.body}</p> : null}
                      </div>
                      <code>{release.tag}</code>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptyLine}>No releases yet.</p>
              )}
            </div>
          </section>
        </div>

        <aside className={styles.sideColumn} aria-label="Project details">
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
                <dd>{project.category || 'Not set'}</dd>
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
              <Link href={`/p/${project.slug}/members`}>All members</Link>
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
              <p className={styles.morePeople}>{plural(members.length - maintainers.length, 'more member')} in the workspace.</p>
            ) : null}
          </section>

          <section className={styles.conversation} aria-labelledby="conversation-title">
            <div className={styles.sideHead}>
              <h2 id="conversation-title">Conversation</h2>
              <span>{channels.length}</span>
            </div>
            {channels.length > 0 ? (
              <ul>
                {channels.map((channel) => (
                  <li key={channel.id}>
                    <Icon name="hash" size={14} />
                    <Link href={`/p/${project.slug}/channels/${channel.id}`}>{channel.name}</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No channels yet.</p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
