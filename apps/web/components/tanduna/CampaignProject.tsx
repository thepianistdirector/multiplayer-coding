import { TaskPublicationStatus } from './TaskPublicationStatus';
import { taskWorkStatus } from '../../lib/task-work-status';
import type { ReactNode } from 'react';
import Link from 'next/link';
import type {
  ChannelSummary,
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
import { GENERATED_COVER_NOTE, GeneratedCover, generatedCover } from './GeneratedCover';
import { Icon } from './Icon';
import { PlainMarkdown, markdownBodyText } from './PlainMarkdown';
import { ProjectMediaGallery } from './ProjectMediaGallery';
import { StatusDot, StatusTag, Tag } from './Tag';
import { mediaPreviewUrl, type ProjectMedia } from '../../lib/project-media-form';
import {
  CROWDFUNDING_REQUIREMENT,
  CROWDFUNDING_STATE,
  REPOSITORY_NOT_RECORDED,
  humanize,
  isMaintainerRole,
  isOpenProposal,
  isOpenTask,
  isPublicProject,
  kindLabel,
  licenseLabel,
  participationLabel,
  plural,
  roleLabel,
  roleRank,
  visibilityLabel,
} from './labels';
import { capacitySlider, firstStoryParagraph } from '../../lib/campaign-discovery';
import styles from './CampaignProject.module.css';

/** One saved story section from the campaign content read: a heading and its Markdown body, in stored order. */
export type StorySection = { heading: string; bodyMarkdown: string };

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
}: {
  project: Project;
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
  // one section after the story; public projects add help and capacity.
  const sectionOrder = [
    'story',
    ...(moreImages ? ['images'] : []),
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
            <Tag tone={isPublic ? 'success' : 'muted'}>{visibilityLabel(project.visibility)}</Tag>
            <Tag dot={false}>{kindLabel(project.kind)}</Tag>
            {isPublic ? <Tag tone="warning">{CROWDFUNDING_STATE}</Tag> : null}
          </div>
          <p className={styles.address}>tanduna / {project.slug}</p>
          <h1>{project.name}</h1>
          <p className={styles.tagline}>{project.tagline}</p>
          {storyExcerpt !== project.tagline ? <p className={styles.heroStory}>{storyExcerpt}</p> : null}
          <div className={styles.actions}>
            {actions}
            {isPublic && capacityProposal ? (
              <a href="#capacity-title" className="td-btn td-btn-ghost td-btn-lg">
                {capacityAvailable ? 'Try capacity preview' : 'Read proposal alternatives'}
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
              {cover ? <GeneratedCover cover={cover} priority /> : art ? <ProjectScene {...art} /> : null}
            </div>
          )}
          <p className={styles.heroCaption}>
            {uploadedCover
              ? [
                  uploadedCover.isReference ? 'Concept reference chosen by the maintainers, not a product screenshot.' : 'Cover image chosen by the maintainers.',
                  uploadedCover.caption.trim(),
                ]
                  .filter((part) => part.length > 0)
                  .join(' ')
              : cover
                ? GENERATED_COVER_NOTE
                : 'Concept illustration of the project theme, not a product screenshot.'}
          </p>
        </div>

        <aside className={styles.snapshot} aria-label="Project snapshot">
          <span className={styles.snapshotLabel}>Project snapshot</span>
          <dl>
            <div>
              <dt>Open proposals</dt>
              <dd>{openProposals.length}</dd>
            </div>
            <div>
              <dt>Unfinished tasks</dt>
              <dd>{openTasks.length}</dd>
            </div>
            <div>
              <dt>Releases</dt>
              <dd>{releases.length}</dd>
            </div>
            <div>
              <dt>Members</dt>
              <dd>{members.length}</dd>
            </div>
          </dl>
          <p>
            {isPublic
              ? 'Current project records, not funds, commitments or progress. Token crowdfunding has not opened for this project.'
              : 'These counts come from the current project records.'}
          </p>
        </aside>
      </header>

      <div className={styles.layout}>
        <div className={styles.mainColumn}>
          <section className={styles.story} aria-labelledby="story-title">
            <div className={styles.sectionHeading}>
              <span>{sectionNumber('story')}</span>
              <div>
                <h2 id="story-title">{isPublic ? 'The project story' : 'About this project'}</h2>
                <p>
                  {isPublic
                    ? 'Why this work exists and where people and their agents could help. A plan, not finished software.'
                    : 'The project description.'}
                </p>
              </div>
            </div>
            {sections.length > 0 ? (
              <div className={styles.storySections}>
                {sections.map((section, index) => (
                  <section key={`${index}:${section.heading}`} className={styles.storySection}>
                    {section.heading.trim() ? <h3>{section.heading}</h3> : null}
                    {section.bodyMarkdown.trim() ? <PlainMarkdown source={section.bodyMarkdown} /> : null}
                  </section>
                ))}
              </div>
            ) : hasStory ? (
              <PlainMarkdown source={project.descriptionMarkdown} skipHeading={project.name} />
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

          {isPublic ? (
            <section className={styles.help} aria-labelledby="help-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber('help')}</span>
                <div>
                  <h2 id="help-title">How you can help</h2>
                  <p>
                    Join for free to discuss the plan. Voting follows each poll’s published rules. {CROWDFUNDING_REQUIREMENT}
                  </p>
                </div>
              </div>
              <ul className={styles.paths}>
                {readyTasks.length > 0 ? (
                  <li className={styles.path}>
                    <h3>Take a task, bring your agents</h3>
                    <p>
                      Pick a ready task, read its acceptance criteria and saved revision, and hand the work to your own
                      coding agent. Maintainers review what comes back.
                    </p>
                    <Link href={tasksHref} className={styles.pathLink}>
                      Browse {plural(readyTasks.length, 'ready task')}
                      <Icon name="arrow-right" size={14} />
                    </Link>
                    <p className={styles.pathNote}>
                      Download the brief, then claim the task in the workspace to coordinate with the team.
                      {backlogTasks.length > 0
                        ? ` ${plural(backlogTasks.length, 'further task is', 'further tasks are')} still in the backlog.`
                        : ''}
                    </p>
                  </li>
                ) : (
                  <li className={styles.path}>
                    <h3>Review the planned work</h3>
                    <p>
                      {backlogTasks.length > 0
                        ? `${plural(backlogTasks.length, 'saved task is', 'saved tasks are')} in the backlog: plans you can read and claim to coordinate with the team.`
                        : unpublishedTasks.length === openTasks.length && unpublishedTasks.length > 0
                          ? 'These tasks are awaiting publication. Maintainers must complete review and poll approval before collaborators can claim them.'
                          : openTasks.length > 0
                          ? 'No task is marked ready yet. Read the unfinished tasks to see the shape of the work.'
                          : 'No tasks have been saved yet. The story and proposals describe the work so far.'}
                    </p>
                    <Link href={tasksHref} className={styles.pathLink}>
                      {backlogTasks.length > 0
                        ? `Read ${plural(backlogTasks.length, 'planned task')}`
                        : 'See the task list'}
                      <Icon name="arrow-right" size={14} />
                    </Link>
                    <p className={styles.pathNote}>
                      Download a planning brief. Confirm readiness, repository and scope before starting implementation.
                    </p>
                  </li>
                )}
                <li className={styles.path}>
                  <h3>Steer the direction</h3>
                  <p>
                    Members discuss alternatives, compare saved estimates and vote. Maintainers decide what becomes a
                    task.
                  </p>
                  <Link href={proposalsHref} className={styles.pathLink}>
                    {openProposals.length > 0
                      ? `Read ${plural(openProposals.length, 'open proposal')}`
                      : 'See proposals'}
                    <Icon name="arrow-right" size={14} />
                  </Link>
                  <p className={styles.pathNote}>
                    {membershipLabel
                      ? 'Check each poll for your eligibility and voting power.'
                      : 'Join for free to take part; each poll shows voting eligibility.'}
                  </p>
                </li>
                <li className={styles.path} data-planned="true">
                  <div className={styles.pathHead}>
                    <h3>Pledge agent capacity</h3>
                    <Tag tone="muted">Upcoming</Tag>
                  </div>
                  <p>
                    A future work allowance backed by your own agent capacity, valued in API-equivalent dollars.
                  </p>
                  {capacityProposal ? (
                    <a href="#capacity-title" className={styles.pathLink}>
                      {capacityAvailable ? 'Try the theoretical capacity preview' : 'Read proposal alternatives'}
                      <Icon name="arrow-right" size={14} />
                    </a>
                  ) : null}
                  <p className={styles.pathNote}>
                    Pledging is not available yet. The preview does not transfer money or run work.
                  </p>
                </li>
              </ul>
            </section>
          ) : null}

          {isPublic ? (
            <section className={styles.capacity} aria-labelledby="capacity-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber('capacity')}</span>
                <div>
                  <h2 id="capacity-title">Explore one proposed direction</h2>
                  <p>Compare a theoretical capacity with one alternative from a current proposal.</p>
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
                    <p className={styles.alternativeNote}>
                      The choices below are alternatives within this proposal. They are not approved roadmap items or a
                      sequence of milestones, and a saved recommendation is advisory.
                    </p>
                  </div>
                  <div className={styles.capacityPreview}>
                    <CampaignCapacityPreview
                      options={capacityProposal.options}
                      recommendation={capacityProposal.proposal.advisory}
                    />
                  </div>
                  <Link
                    href={`/p/${project.slug}/proposals/${capacityProposal.proposal.id}`}
                    className={styles.inlineLink}
                  >
                    Open the proposal and conversation
                    <Icon name="arrow-right" size={14} />
                  </Link>
                </div>
              ) : (
                <Empty
                  title="No structured capacity preview yet."
                  body="A preview appears when an open proposal records alternatives and their planning estimates."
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
                <h2 id="activity-title">Ideas becoming work</h2>
                <p>Current proposals, tasks and releases from the saved project records.</p>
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
                <p className={styles.emptyLine}>Nothing open right now. Members can propose a direction in the workspace.</p>
              )}
            </div>

            <div className={styles.activityBlock}>
              <div className={styles.blockHead}>
                <h3>Unfinished tasks</h3>
                <span>
                  {openTasks.length}
                  {openTasks.length > 0 ? ` · ${readyTasks.length} ready · ${backlogTasks.length} in backlog${unpublishedTasks.length ? ` · ${unpublishedTasks.length} awaiting publication` : ''}` : ''}
                </span>
                <Link href={tasksHref}>All tasks</Link>
              </div>
              {openTasks.length > 0 ? (
                <ul className={styles.rows}>
                  {openTasks.map((task) => (
                    <li key={task.id}>
                      <StatusDot kind="task" status={taskWorkStatus(task.status, task.publication)} />
                      <div>
                        <Link href={taskHref(task.id)}>{task.title}</Link>
                        <TaskPublicationStatus publication={task.publication ?? null} />
                        <p>
                          {plural(task.acceptanceCriteria.length, 'acceptance criterion', 'acceptance criteria')} · revision{' '}
                          {task.revision}
                        </p>
                      </div>
                      <StatusTag kind="task" status={taskWorkStatus(task.status, task.publication)} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptyLine}>
                  {closedTasks > 0
                    ? `${plural(closedTasks, 'task')} completed or cancelled.`
                    : 'No tasks have been opened yet.'}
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
                <p className={styles.emptyLine}>No release has been published yet.</p>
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
                <dt>Declared license</dt>
                <dd>{licenseLabel(project.licenseSpdx)}</dd>
              </div>
              {isPublic ? (
                <>
                  <div>
                    <dt>Public repository</dt>
                    <dd>{repository ? <a href={repository.htmlUrl} className="break-all underline underline-offset-4 hover:text-[var(--accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{repository.fullName}</a> : REPOSITORY_NOT_RECORDED}</dd>
                  </div>
                  {repository ? <div>
                    <dt>Observed repository license</dt>
                    <dd>{repository.licenseSpdx ?? 'Not detected'}</dd>
                  </div> : null}
                  <div>
                    <dt>Token crowdfunding</dt>
                    <dd>{CROWDFUNDING_STATE}</dd>
                  </div>
                </>
              ) : null}
              <div>
                <dt>Participation</dt>
                <dd>{participationLabel(project)}</dd>
              </div>
              <div>
                <dt>Category</dt>
                <dd>{project.category || 'Not set'}</dd>
              </div>
              <div>
                <dt>Project status</dt>
                <dd>{humanize(project.status)}</dd>
              </div>
            </dl>
            {isPublic ? <p className={styles.factNote}>{CROWDFUNDING_REQUIREMENT}</p> : null}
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
