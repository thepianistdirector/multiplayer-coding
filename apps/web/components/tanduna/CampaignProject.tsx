import { TaskPublicationStatus } from './TaskPublicationStatus';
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
import { GeneratedCover, generatedCover } from './GeneratedCover';
import { Icon } from './Icon';
import { PlainMarkdown, markdownBodyText } from './PlainMarkdown';
import { PlanMeter } from './PlanMeter';
import { planProgress } from '../../lib/landing-campaigns';
import { StatusDot, StatusTag, Tag } from './Tag';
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

/** One saved story section from the campaign content read: a heading and its Markdown body, in stored order. */
export type StorySection = { heading: string; bodyMarkdown: string };

/**
 * Public presentation of one project. Every public project uses this story-first
 * layout, whatever its kind or license; those stay separate facts in the hero tags
 * and the fact sheet. Token crowdfunding needs an open-source project with a
 * public GitHub repository, and project reads carry no observed repository or
 * license evidence, so every public project shows the same "In preparation"
 * state. Nothing here is inferred from slug, kind, declared license or task
 * repository IDs. Unlisted and private projects a member can open use the same
 * layout with plain wording and without the public-only sections.
 *
 * Contribution paths link only to places that exist today: tasks, proposals,
 * channels, releases and the theoretical capacity preview. A public project's
 * task links open the public task page, where the saved Markdown brief can be
 * downloaded; unlisted and private projects keep their workspace task pages. The
 * brief is saved instructions only. Capacity pledges, local execution, waves and
 * model restrictions remain upcoming and get no control.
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
}: {
  project: Project;
  repository?: { htmlUrl: string; fullName: string; licenseSpdx: string | null } | null;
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
  // plan the maintainers have not marked ready, so only READY tasks are offered as
  // work to take. This reads saved status alone, never slug or kind.
  const openTasks = tasks.filter((task) => isOpenTask(task.status));
  const closedTasks = tasks.length - openTasks.length;
  const readyTasks = openTasks.filter((task) => task.status === 'READY');
  const backlogTasks = openTasks.filter((task) => task.status === 'BACKLOG');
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
  // The four prepared projects show their AI-generated reference image (exact slug
  // map, static asset); every other project keeps its decorative scene.
  const cover = generatedCover(project.slug);
  const art = cover ? null : projectArt(project);
  const tasksHref = `/p/${project.slug}/tasks`;
  // Public projects open the public task page (with the brief download); other
  // projects keep the workspace task page. The list links stay on the workspace.
  const taskHref = (taskId: string) =>
    isPublic ? `/projects/${project.slug}/tasks/${taskId}` : `/p/${project.slug}/tasks/${taskId}`;
  const proposalsHref = `/p/${project.slug}/proposals`;
  // Section numbers follow what is actually rendered: public projects add help and capacity.
  const sectionNumber = (index: number) => String(index).padStart(2, '0');
  const activityIndex = isPublic ? 4 : 2;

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
          <div className={styles.heroCover}>
            {cover ? <GeneratedCover cover={cover} priority /> : art ? <ProjectScene {...art} /> : null}
          </div>
        </div>

        <aside className={styles.snapshot} aria-label="Plan progress">
          <PlanMeter plan={planProgress(tasks)} size="lg" />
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
              <span>{sectionNumber(1)}</span>
              <div>
                <h2 id="story-title">{isPublic ? 'The story' : 'About this project'}</h2>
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

          {isPublic ? (
            <section className={styles.help} aria-labelledby="help-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber(2)}</span>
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
                  <p>A work allowance backed by your own agent capacity. The maintainer dispatches tasks within it.</p>
                  {capacityProposal ? (
                    <a href="#capacity-title" className={styles.pathLink}>
                      {capacityAvailable ? 'Try the theoretical capacity preview' : 'Read proposal alternatives'}
                      <Icon name="arrow-right" size={14} />
                    </a>
                  ) : null}
                </li>
              </ul>
            </section>
          ) : null}

          {isPublic ? (
            <section className={styles.capacity} aria-labelledby="capacity-title">
              <div className={styles.sectionHeading}>
                <span>{sectionNumber(3)}</span>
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
              <span>{sectionNumber(activityIndex)}</span>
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
                  {openTasks.length > 0 ? ` · ${readyTasks.length} ready · ${backlogTasks.length} in backlog` : ''}
                </span>
                <Link href={tasksHref}>All tasks</Link>
              </div>
              {openTasks.length > 0 ? (
                <ul className={styles.rows}>
                  {openTasks.map((task) => (
                    <li key={task.id}>
                      <StatusDot kind="task" status={task.status} />
                      <div>
                        <Link href={taskHref(task.id)}>{task.title}</Link>
                        <TaskPublicationStatus publication={task.publication ?? null} />
                        <p>
                          {plural(task.acceptanceCriteria.length, 'criterion', 'criteria')} · rev {task.revision}
                        </p>
                      </div>
                      <StatusTag kind="task" status={task.status} />
                    </li>
                  ))}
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
                    <dd>{repository ? <a href={repository.htmlUrl} className="td-link break-all">{repository.fullName}</a> : REPOSITORY_NOT_RECORDED}</dd>
                  </div>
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
