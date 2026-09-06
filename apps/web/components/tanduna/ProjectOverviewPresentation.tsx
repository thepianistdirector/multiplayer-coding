'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import type { TaskSummary, PullSummary, ReleaseSummary } from '../../lib/scoped';
import { GitHubRepositoryConnection } from './GitHubRepositoryConnection';
import { Empty } from './Empty';
import { Icon } from './Icon';
import { Bar, ContentTitle, Group } from './LocationBar';
import { ProjectPeople, type MemberEntry, type ChannelEntry } from './ProjectNav';
import { ProjectMediaGallery } from './ProjectMediaGallery';
import { ProjectWorkListTasks } from './ProjectWorkList';
import type { ProjectMedia } from '../../lib/project-media-form';
import { StatusDot, StatusTag, Tag } from './Tag';
import { CROWDFUNDING_STATE, REPOSITORY_NOT_RECORDED, humanize, kindLabel, licenseLabel, participationLabel, plural, roleLabel, visibilityLabel } from './labels';

export interface ProjectOverviewPresentationProps {
  project: { slug: string; name: string; tagline: string; visibility: string; kind: string; licenseSpdx: string | null; category: string | null };
  signedIn: boolean;
  membershipRole: string | null;
  isPublic: boolean;
  memberCount: number;
  readinessLabel: string;
  openTasks: TaskSummary[];
  openTaskCount: number;
  openProposals: { id: string; title: string; status: string; equalWeights: boolean; voteLabel: string; hasAdvisory: boolean }[];
  proposalCount: number;
  shownRuns: { id: string; status: string; branch: string | null; taskTitle: string }[];
  activeRunCount: number;
  runCount: number;
  shownPulls: PullSummary[];
  pullCount: number;
  shownReleases: ReleaseSummary[];
  releaseCount: number;
  buildSlots: { activeCount: number; max: number };
  members: MemberEntry[];
  channels: ChannelEntry[];
  connection: ComponentProps<typeof GitHubRepositoryConnection>['initialConnection'];
  canConnect: boolean;
  canEditStory?: boolean;
  connectionEnabled: boolean;
  callbackStatus: string | null;
  /** The saved gallery in its order, first image as cover; empty when none is saved. */
  images?: ProjectMedia[];
  /** Whether this viewer may open the gallery editor. Independent of `canEditStory`. */
  canEditImages?: boolean;
}

/** Resolved display data owns its host JSX locally; scoped reads stay in the server page. */
export function ProjectOverviewPresentation({ project, signedIn, membershipRole, isPublic, memberCount, readinessLabel, openTasks, openTaskCount, openProposals, proposalCount, shownRuns, activeRunCount, runCount, shownPulls, pullCount, shownReleases, releaseCount, buildSlots, members, channels, connection, canConnect, canEditStory = false, connectionEnabled, callbackStatus, images = [], canEditImages = false }: ProjectOverviewPresentationProps) {
  const imagesHref = `/p/${project.slug}/images`;
  const tasksHref = `/p/${project.slug}/tasks`;
  const proposalsHref = `/p/${project.slug}/proposals`;
  const publicHref = `/projects/${project.slug}`;
  // The one next step for this viewer, from what is known: member, signed in, or anonymous.
  const nextStep = membershipRole ? (
    <Link href={tasksHref} className="td-btn td-btn-primary td-btn-sm">
      <Icon name="check" size={14} />
      {readinessLabel}
    </Link>
  ) : signedIn ? (
    <Link href={publicHref} className="td-btn td-btn-primary td-btn-sm">
      About and join
    </Link>
  ) : (
    <Link href="/auth/sign-in" className="td-btn td-btn-primary td-btn-sm">
      Sign in to join
    </Link>
  );

  return (
    <>
      <Bar
        crumbs={[{ label: project.name }]}
        meta={<span>{plural(memberCount, 'member')}</span>}
        actions={
          <>
            <Link href={publicHref} className="td-btn td-btn-ghost td-btn-sm">
              {isPublic ? 'Public page' : 'About'}
            </Link>
            {canEditStory ? <Link href={`/p/${project.slug}/story`} className="td-btn td-btn-sm">Edit story</Link> : null}
            {canEditImages ? <Link href={imagesHref} className="td-btn td-btn-sm">Edit images</Link> : null}
            {signedIn ? (
              <Link href={`/p/${project.slug}/proposals/new`} className="td-btn td-btn-sm">
                <Icon name="plus" size={14} />
                New proposal
              </Link>
            ) : null}
          </>
        }
      />
      <main className="td-content td-content-wide">
        <ContentTitle
          title={project.name}
          sub={project.tagline}
          tags={
            <>
              <Tag tone={isPublic ? 'success' : 'muted'}>{visibilityLabel(project.visibility)}</Tag>
              <Tag dot={false}>{kindLabel(project.kind)}</Tag>
              {isPublic ? <Tag tone="warning">{CROWDFUNDING_STATE}</Tag> : null}
              {membershipRole ? <Tag tone="accent">You: {roleLabel(membershipRole)}</Tag> : null}
            </>
          }
          actions={nextStep}
        />

        <div className="mt-6 rounded-lg border border-[var(--border)] p-4">
          <GitHubRepositoryConnection key={project.slug} projectSlug={project.slug}
            initialConnection={connection} canConnect={canConnect}
            enabled={connectionEnabled}
            {...(callbackStatus ? { callbackStatus } : {})} />
        </div>
        {images.length > 0 ? (
          <section className="td-group mt-6" aria-labelledby="images-title">
            <div className="td-group-head">
              <h2 id="images-title">Images</h2>
              <span className="td-group-count">{images.length}</span>
              {canEditImages ? (
                <Link href={imagesHref} className="td-link ml-auto text-[12px]">
                  Edit images
                </Link>
              ) : null}
            </div>
            <ProjectMediaGallery images={images} projectName={project.name} />
          </section>
        ) : null}
        <div className="td-split mt-6">
          <div>
            <Group
              id="decisions-title"
              title="Decisions"
              count={`${openProposals.length} open`}
              href={proposalsHref}
              hrefLabel="All proposals"
              flush
            >
              {openProposals.length > 0 ? (
                <ul className="td-list">
                  {openProposals.map((proposal) => {
                    const equal = proposal.equalWeights;
                    return (
                      <li key={proposal.id} className="td-row">
                        <StatusDot kind="proposal" status={proposal.status} />
                        <div className="td-row-main">
                          <Link href={`/p/${project.slug}/proposals/${proposal.id}`} className="td-row-title">
                            {proposal.title}
                          </Link>
                          <p className="td-row-facts">
                            <span>
                              {proposal.voteLabel}
                            </span>
                            <span>{equal ? 'Equal weights' : 'Weighted ballots'}</span>
                            {proposal.hasAdvisory ? <span>Recommendation saved</span> : null}
                          </p>
                        </div>
                        <div className="td-row-meta">
                          <StatusTag kind="proposal" status={proposal.status} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty
                  align="start"
                  title={proposalCount === 0 ? 'No proposals yet.' : 'Nothing open right now.'}
                  body="Members propose what to build next and vote on it."
                  actions={
                    <Link href={signedIn ? `/p/${project.slug}/proposals/new` : proposalsHref} className="td-btn td-btn-sm">
                      {signedIn ? 'New proposal' : 'See proposals'}
                    </Link>
                  }
                />
              )}
            </Group>

            <Group id="work-title" title="Work" count={`${openTaskCount} open`} href={tasksHref} hrefLabel="All tasks">
              {openTaskCount > 0 ? (
                <>
                  <ProjectWorkListTasks slug={project.slug} tasks={openTasks} />
                  {openTaskCount > 8 ? (
                    <p className="td-more">Showing 8 of {plural(openTaskCount, 'open task')}.</p>
                  ) : null}
                </>
              ) : (
                <Empty
                  align="start"
                  title="No open tasks."
                  body="Maintainers create tasks from approved proposals."
                  actions={
                    <Link href={tasksHref} className="td-btn td-btn-sm">
                      See all tasks
                    </Link>
                  }
                />
              )}
            </Group>

            <Group
              id="execution-title"
              title="Execution"
              count={plural(activeRunCount, 'active run')}
              href={`/p/${project.slug}/builds`}
              hrefLabel="Build slots"
            >
              {shownRuns.length > 0 ? (
                <>
                  <ul className="td-list">
                    {shownRuns.map((run) => (
                      <li key={run.id} className="td-row">
                        <StatusDot kind="run" status={run.status} />
                        <div className="td-row-main">
                          <Link href={`/p/${project.slug}/runs/${run.id}`} className="td-row-title">
                            {run.taskTitle}
                          </Link>
                          <p className="td-row-sub font-mono">{run.branch ?? 'No branch yet'}</p>
                        </div>
                        <div className="td-row-meta">
                          <StatusTag kind="run" status={run.status} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  {runCount > shownRuns.length ? (
                    <p className="td-more">Showing {shownRuns.length} of {plural(runCount, 'run')}, active first.</p>
                  ) : null}
                </>
              ) : (
                <Empty
                  align="start"
                  title="No runs yet."
                  body="Agent execution and capacity pledging are upcoming."
                />
              )}
            </Group>

            <Group id="review-title" title="Review" href={`/p/${project.slug}/pulls`} hrefLabel="All pull requests">
              {shownPulls.length > 0 ? (
                <>
                  <ul className="td-list">
                    {shownPulls.map((pull) => (
                      <li key={pull.id} className="td-row">
                        <Icon name="pull" className="shrink-0 text-[var(--text-muted)]" />
                        <div className="td-row-main">
                          {pull.htmlUrl ? (
                            <a href={pull.htmlUrl} className="td-row-title" rel="noopener noreferrer">
                              #{pull.number} {pull.title}
                            </a>
                          ) : (
                            <span className="td-row-title">
                              #{pull.number} {pull.title}
                            </span>
                          )}
                          {pull.htmlUrl ? <p className="td-row-sub">Opens on GitHub</p> : null}
                        </div>
                        <div className="td-row-meta">
                          <Tag tone={pull.draft ? 'accent' : 'info'}>{pull.draft ? 'Draft' : 'Ready'}</Tag>
                          <Tag tone="muted">{humanize(pull.state)}</Tag>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {pullCount > shownPulls.length ? (
                    <p className="td-more">
                      Showing {shownPulls.length} of {plural(pullCount, 'pull request')}, highest number first.
                    </p>
                  ) : null}
                </>
              ) : (
                <Empty
                  align="start"
                  title="No pull requests yet."
                  body="Pull requests from the project’s repository appear here."
                />
              )}
            </Group>

            <Group id="releases-title" title="Releases" href={`/p/${project.slug}/releases`} hrefLabel="All releases">
              {shownReleases.length > 0 ? (
                <>
                  <ul className="td-list">
                    {shownReleases.map((release) => (
                      <li key={release.id} className="td-row">
                        <Icon name="tag" className="shrink-0 text-[var(--text-muted)]" />
                        <div className="td-row-main">
                          <Link href={`/projects/${project.slug}/releases/${release.id}`} className="td-row-title">
                            {release.title}
                          </Link>
                          {release.body ? <p className="td-row-sub">{release.body}</p> : null}
                        </div>
                        <div className="td-row-meta">
                          <span className="font-mono">{release.tag}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {releaseCount > shownReleases.length ? (
                    <p className="td-more">
                      Showing {shownReleases.length} of {plural(releaseCount, 'release')}.
                    </p>
                  ) : null}
                </>
              ) : (
                <Empty align="start" title="No releases yet." />
              )}
            </Group>
          </div>

          <aside aria-label="Project properties">
            <section className="td-group !mt-0" aria-labelledby="properties-title">
              <div className="td-group-head">
                <h2 id="properties-title">Properties</h2>
              </div>
              <dl className="td-props">
                <dt>Members</dt>
                <dd>{memberCount}</dd>
                <dt>Open proposals</dt>
                <dd>{openProposals.length}</dd>
                <dt>Open tasks</dt>
                <dd>{openTaskCount}</dd>
                <dt>Build slots</dt>
                <dd>
                  {buildSlots.activeCount} of {buildSlots.max} in use
                </dd>
                <dt>Active runs</dt>
                <dd>{activeRunCount}</dd>
                <dt>Participation</dt>
                <dd>{participationLabel(project)}</dd>
                <dt>Declared license</dt>
                <dd>{licenseLabel(project.licenseSpdx)}</dd>
                {isPublic ? (
                  <>
                    <dt>Public repository</dt>
                    <dd>{connection ? <a href={connection.htmlUrl} className="td-link break-all">{connection.fullName}</a> : REPOSITORY_NOT_RECORDED}</dd>
                    <dt>Token crowdfunding</dt>
                    <dd>{CROWDFUNDING_STATE}</dd>
                  </>
                ) : null}
                <dt>Category</dt>
                <dd>{project.category || 'Not set'}</dd>
              </dl>
            </section>
            <ProjectPeople slug={project.slug} members={members} presorted />
            <section className="td-group" aria-labelledby="discuss-context-title">
              <div className="td-group-head">
                <h2 id="discuss-context-title">Discuss</h2>
                <span className="td-group-count">{channels.length}</span>
              </div>
              {channels.length > 0 ? (
                <ul className="td-list">
                  {channels.map((channel) => (
                    <li key={channel.id} className="td-row !min-h-[36px]">
                      <Icon name="hash" className="shrink-0 text-[var(--text-muted)]" />
                      <div className="td-row-main">
                        <Link href={`/p/${project.slug}/channels/${channel.id}`} className="td-row-title !text-[13px]">
                          {channel.name}
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="td-more">No channels yet.</p>
              )}
            </section>
          </aside>
        </div>
      </main>
    </>
  );
}
