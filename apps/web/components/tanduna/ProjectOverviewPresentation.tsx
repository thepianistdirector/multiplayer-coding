'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { authReturnEntry } from '../../lib/auth-return';
import type { TaskSummary, PullSummary, ReleaseSummary } from '../../lib/scoped';
import { GitHubRepositoryConnection } from './GitHubRepositoryConnection';
import { Empty } from './Empty';
import { Bar, ContentTitle, Group } from './LocationBar';
import type { MemberEntry, ChannelEntry } from './ProjectNav';
import { ProjectMediaGallery } from './ProjectMediaGallery';
import { ProjectProgress, type ProgressSummary } from './ProjectProgress';
import type { ProjectMedia } from '../../lib/project-media-form';
import { StatusDot, StatusTag, Tag } from './Tag';
import { REPOSITORY_NOT_RECORDED, kindLabel, licenseLabel, plural, roleLabel, visibilityLabel } from './labels';
import { taskWorkStatus } from '../../lib/task-work-status';
import { RepositoryName } from './RepositoryName';

export interface ProjectOverviewPresentationProps {
  project: { slug: string; name: string; tagline: string; visibility: string; kind: string; licenseSpdx: string | null; category: string | null };
  signedIn: boolean;
  membershipRole: string | null;
  isPublic: boolean;
  memberCount: number;
  /** Label of the one task link for a member, from saved task status only. */
  readinessLabel: string;
  /** Destination of that link; preselects the existing available filter when claimable work exists. */
  readinessHref?: string;
  /** One line of counts by state, no zero parts; empty when there is nothing to say. */
  readinessSummary?: string;
  /** Open tasks a member could claim now, in contract order; the page passes at most a few. */
  availableTasks?: TaskSummary[];
  availableCount?: number;
  openTasks: TaskSummary[];
  openTaskCount: number;
  openProposals: { id: string; title: string; status: string; equalWeights: boolean; voteLabel: string; hasAdvisory: boolean }[];
  proposalCount: number;
  /** True when at least one approved task plan is published and visible to this viewer; enables the one Roadmap link. */
  hasPublishedPlan?: boolean;
  shownRuns: { id: string; status: string; branch: string | null; taskTitle: string }[];
  activeRunCount: number;
  runCount: number;
  shownPulls: PullSummary[];
  pullCount: number;
  openPullCount?: number;
  shownReleases: ReleaseSummary[];
  releaseCount: number;
  buildSlots: { activeCount: number; max: number };
  /** Kept for existing callers; the overview no longer lists people or channels. */
  members?: MemberEntry[];
  channels?: ChannelEntry[];
  connection: ComponentProps<typeof GitHubRepositoryConnection>['initialConnection'];
  canConnect: boolean;
  canEditStory?: boolean;
  connectionEnabled: boolean;
  callbackStatus: string | null;
  /** The saved gallery in its order, first image as cover; empty when none is saved. */
  images?: ProjectMedia[];
  /** Whether this viewer may open the gallery editor. Independent of `canEditStory`. */
  canEditImages?: boolean;
  /** Whether this viewer may correct the project's name and tagline (project owner/admin or owning-org admin). */
  canEditDetails?: boolean;
  /** Published-plan progress from the server read; shown under the title when supplied. */
  publishedProgress?: ProgressSummary;
}

/** At most this many rows per summary; the section link opens the full list. */
const SUMMARY_ROWS = 5;

/**
 * Orientation surface: who the project is, the decisions a person can take part
 * in, the work a person could take, and the project's details with contextual
 * links to its records. Lists are short summaries; every full list is one link
 * away. Resolved display data owns its host JSX locally; scoped reads stay in
 * the server page.
 */
export function ProjectOverviewPresentation({
  project,
  signedIn,
  membershipRole,
  isPublic,
  memberCount,
  readinessLabel,
  readinessHref,
  readinessSummary,
  availableTasks,
  availableCount,
  openTasks,
  openTaskCount,
  openProposals,
  proposalCount,
  hasPublishedPlan = false,
  activeRunCount,
  runCount,
  pullCount,
  openPullCount,
  releaseCount,
  connection,
  canConnect,
  canEditStory = false,
  connectionEnabled,
  callbackStatus,
  images = [],
  canEditImages = false,
  canEditDetails = false,
  publishedProgress,
}: ProjectOverviewPresentationProps) {
  const imagesHref = `/p/${project.slug}/images`;
  const tasksHref = `/p/${project.slug}/tasks`;
  const proposalsHref = `/p/${project.slug}/proposals`;
  const publicHref = `/projects/${project.slug}`;
  // Accepted direction lives on the existing aggregate published-plan page, never summarized here.
  const roadmapHref = `/projects/${project.slug}/roadmap`;
  const taskLinkHref = readinessHref ?? tasksHref;
  // Work summary: claimable tasks when the page supplies them, otherwise the open ones.
  const workRows = (availableTasks ?? openTasks).slice(0, SUMMARY_ROWS);
  const workCount = availableTasks ? (availableCount ?? availableTasks.length) : openTaskCount;
  const workLabel = availableTasks ? 'available' : 'open';
  const proposalRows = openProposals.slice(0, SUMMARY_ROWS);
  // The one next step for this viewer, from what is known: member, signed in, or anonymous.
  const nextStep = membershipRole ? (
    <Link href={taskLinkHref} className="td-btn td-btn-primary td-btn-sm">
      {readinessLabel}
    </Link>
  ) : signedIn ? (
    <Link href={publicHref} className="td-btn td-btn-primary td-btn-sm">
      Join
    </Link>
  ) : (
    <Link href={authReturnEntry('/auth/sign-in', publicHref)} className="td-btn td-btn-primary td-btn-sm">
      Sign in
    </Link>
  );
  const repository = (
    <GitHubRepositoryConnection key={project.slug} projectSlug={project.slug}
      initialConnection={connection} canConnect={canConnect}
      enabled={connectionEnabled}
      {...(callbackStatus ? { callbackStatus } : {})} />
  );

  return (
    <>
      <Bar
        crumbs={[{ label: project.name }]}
        meta={<span>{plural(memberCount, 'member')}</span>}
        actions={
          <Link href={publicHref} className="td-btn td-btn-ghost td-btn-sm">
            {isPublic ? 'Public page' : 'About'}
          </Link>
        }
      />
      <main className="td-content td-content-wide">
        {/* After a GitHub callback the receipt renders first, before anything else on the page. */}
        {callbackStatus ? (
          <div className="mb-6 rounded-lg border border-[var(--border)] p-4">{repository}</div>
        ) : null}
        <ContentTitle
          title={project.name}
          sub={project.tagline}
          tags={
            <>
              <Tag tone={isPublic ? 'success' : 'muted'}>{visibilityLabel(project.visibility)}</Tag>
              <Tag dot={false}>{kindLabel(project.kind)}</Tag>
              {membershipRole ? <Tag tone="accent">You: {roleLabel(membershipRole)}</Tag> : null}
            </>
          }
          actions={nextStep}
        />
        {publishedProgress ? (
          <div className="mt-5 max-w-[720px] rounded-lg border border-[var(--border-subtle)] px-4 py-3">
            {/* No link here: the one Roadmap link stays below Proposals, so the page keeps a single route to all plans. */}
            <ProjectProgress summary={publishedProgress} compact heading="Project progress" />
          </div>
        ) : null}

        <div className="td-split mt-6">
          <div>
            <Group
              id="decisions-title"
              title="Proposals"
              {...(openProposals.length > 0 ? { count: `${openProposals.length} open` } : {})}
              href={proposalsHref}
              hrefLabel="Proposals"
              flush
            >
              {proposalRows.length > 0 ? (
                <>
                  <ul className="td-list">
                    {proposalRows.map((proposal) => (
                      <li key={proposal.id} className="td-row">
                        <StatusDot kind="proposal" status={proposal.status} />
                        <div className="td-row-main">
                          <Link href={`/p/${project.slug}/proposals/${proposal.id}`} className="td-row-title">
                            {proposal.title}
                          </Link>
                        </div>
                        <div className="td-row-meta">
                          <StatusTag kind="proposal" status={proposal.status} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  {openProposals.length > proposalRows.length ? (
                    <p className="td-more">Showing {proposalRows.length} of {plural(openProposals.length, 'open proposal')}.</p>
                  ) : null}
                </>
              ) : (
                <Empty align="start" title={proposalCount === 0 ? 'No proposals yet.' : 'Nothing open.'} />
              )}
              {hasPublishedPlan ? (
                <p className="td-more">
                  <Link href={roadmapHref} className="td-link" prefetch={false}>
                    Roadmap
                  </Link>
                </p>
              ) : null}
            </Group>

            <Group
              id="work-title"
              title="Quests"
              {...(workCount > 0 ? { count: `${workCount} ${workLabel}` } : {})}
              href={taskLinkHref}
              hrefLabel="Quests"
            >
              {workRows.length > 0 ? (
                <>
                  <ul className="td-list">
                    {workRows.map((task) => {
                      const workStatus = taskWorkStatus(task.status, task.publication);
                      return (
                        <li key={task.id} className="td-row">
                          <StatusDot kind="task" status={workStatus} />
                          <div className="td-row-main">
                            <Link href={`/p/${project.slug}/tasks/${task.id}`} className="td-row-title">
                              {task.title}
                            </Link>
                          </div>
                          <div className="td-row-meta">
                            <StatusTag kind="task" status={workStatus} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {workCount > workRows.length ? (
                    <p className="td-more">Showing {workRows.length} of {workCount}.</p>
                  ) : null}
                </>
              ) : (
                <Empty
                  align="start"
                  title={openTaskCount === 0 ? 'No open quests.' : 'Nothing available to claim.'}
                />
              )}
              {readinessSummary ? <p className="td-more">{readinessSummary}</p> : null}
            </Group>

            {images.length > 0 ? (
              <Group id="images-title" title="Images" count={images.length}>
                <ProjectMediaGallery images={images} projectName={project.name} />
              </Group>
            ) : null}
          </div>

          <aside aria-label="Project details">
            <section className="td-group !mt-0" aria-labelledby="details-title">
              <div className="td-group-head">
                <h2 id="details-title">Details</h2>
              </div>
              <dl className="td-props">
                <dt>Members</dt>
                <dd>
                  {memberCount} <Link href={`/p/${project.slug}/members`} className="td-link">Members</Link>
                </dd>
                <dt>License</dt>
                <dd>{licenseLabel(project.licenseSpdx)}</dd>
                {isPublic ? (
                  <>
                    <dt>Repository</dt>
                    <dd>{connection ? <a href={connection.htmlUrl} className="td-link break-words"><RepositoryName fullName={connection.fullName} /></a> : REPOSITORY_NOT_RECORDED}</dd>
                  </>
                ) : null}
                {project.category ? (
                  <>
                    <dt>Category</dt>
                    <dd>{project.category}</dd>
                  </>
                ) : null}
                <dt>Pulls</dt>
                <dd>
                  {openPullCount !== undefined && openPullCount > 0 ? `${openPullCount} open` : pullCount > 0 ? pullCount : 'None'}{' '}
                  <Link href={`/p/${project.slug}/pulls`} className="td-link">Pulls</Link>
                </dd>
                <dt>Releases</dt>
                <dd>
                  {releaseCount > 0 ? releaseCount : 'None'}{' '}
                  <Link href={`/p/${project.slug}/releases`} className="td-link">Releases</Link>
                </dd>
                <dt>Runs</dt>
                <dd>
                  {activeRunCount > 0 ? `${activeRunCount} active` : runCount > 0 ? runCount : 'None'}{' '}
                  <Link href={`/p/${project.slug}/builds`} className="td-link">Builds</Link>
                </dd>
                <dt>Credits</dt>
                <dd>
                  <Link href={`/p/${project.slug}/treasury`} className="td-link">Treasury</Link>
                </dd>
              </dl>
            </section>
            {callbackStatus ? null : (
              <section className="td-group" aria-label="Repository connection">
                <div className="rounded-lg border border-[var(--border)] p-4">{repository}</div>
              </section>
            )}
            {/* The one place to edit the public presentation; Images also covers the first upload. */}
            {canEditStory || canEditImages || canEditDetails ? (
              <details className="td-details mt-6">
                <summary>Presentation</summary>
                <nav aria-label="Edit presentation" className="td-details-body td-nav">
                  {canEditDetails ? (
                    <Link href={`/p/${project.slug}/details`} className="td-nav-link">
                      <span className="td-nav-label">Name and category</span>
                    </Link>
                  ) : null}
                  {canEditStory ? (
                    <Link href={`/p/${project.slug}/story`} className="td-nav-link">
                      <span className="td-nav-label">Story</span>
                    </Link>
                  ) : null}
                  {canEditImages ? (
                    <Link href={imagesHref} className="td-nav-link">
                      <span className="td-nav-label">Images</span>
                    </Link>
                  ) : null}
                </nav>
              </details>
            ) : null}
          </aside>
        </div>
      </main>
    </>
  );
}
