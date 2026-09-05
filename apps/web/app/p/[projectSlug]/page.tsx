import Link from 'next/link';
import { GitHubRepositoryConnection } from '../../../components/tanduna/GitHubRepositoryConnection';
import { publicRepositoryConnection } from '../../../lib/github-connection-handlers';
import { Empty } from '../../../components/tanduna/Empty';
import { Icon } from '../../../components/tanduna/Icon';
import { Bar, ContentTitle, Group } from '../../../components/tanduna/LocationBar';
import { ProjectPeople } from '../../../components/tanduna/ProjectNav';
import {
  ProjectWorkListTasks,
  readinessAction,
  taskReadiness,
} from '../../../components/tanduna/ProjectWorkList';
import { formatMoment } from '../../../components/tanduna/PollPolicy';
import { StatusDot, StatusTag, Tag } from '../../../components/tanduna/Tag';
import {
  CROWDFUNDING_STATE,
  REPOSITORY_NOT_RECORDED,
  humanize,
  isActiveRun,
  isOpenProposal,
  isOpenTask,
  isPublicProject,
  kindLabel,
  licenseLabel,
  participationLabel,
  plural,
  roleLabel,
  visibilityLabel,
} from '../../../components/tanduna/labels';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { isEqualWeightPolicy } from '../../../lib/poll-form';
import {
  listProjectBuildSlots,
  listProjectHome,
  listProjectProposals,
  listProjectPulls,
  listProjectReleases,
  listProjectTasks,
  loadProjectWorkspace,
} from '../../../lib/scoped';

/**
 * Project overview: one stable header (identity, state, the viewer's next step),
 * then the work area in reading order: decisions, work, execution, review,
 * releases. Properties, people and channels sit in the right column. Every row
 * opens a real page; every empty state names the next action.
 */
export default async function ProjectHome({ params, searchParams }: { params: Promise<{ projectSlug: string }>; searchParams: Promise<{ github?: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const { project, runs, memberCount } = await loadOrNotFound(() => listProjectHome(app, projectSlug, viewerId));
  // Every query is viewer-scoped through the contract; any denial collapses to the shared 404.
  const [{ tasks }, { proposals }, { pulls }, { releases }, buildSlots, { members, channels }] = await Promise.all([
    loadOrNotFound(() => listProjectTasks(app, projectSlug, viewerId)),
    loadOrNotFound(() => listProjectProposals(app, projectSlug, viewerId)),
    loadOrNotFound(() => listProjectPulls(app, projectSlug, viewerId)),
    loadOrNotFound(() => listProjectReleases(app, projectSlug, viewerId)),
    loadOrNotFound(() => listProjectBuildSlots(app, projectSlug, viewerId)),
    loadOrNotFound(() => loadProjectWorkspace(app, projectSlug, viewerId)),
  ]);

  const openTasks = tasks.filter((task) => isOpenTask(task.status));
  const openProposals = [...proposals].reverse().filter((proposal) => isOpenProposal(proposal.status));
  const activeRuns = runs.filter((run) => isActiveRun(run.status));
  // No summary carries a timestamp, so nothing below claims recency. Runs: active first,
  // then a stable id order. Pull requests: highest GitHub number first. Releases: as returned.
  const shownRuns = [...runs]
    .sort(
      (a, b) => Number(isActiveRun(b.status)) - Number(isActiveRun(a.status)) || a.id.localeCompare(b.id),
    )
    .slice(0, 5);
  const shownPulls = [...pulls].sort((a, b) => b.number - a.number).slice(0, 5);
  const shownReleases = releases.slice(0, 3);
  const titleOf = (taskId: string) => tasks.find((task) => task.id === taskId)?.title ?? 'Task';
  const isPublic = isPublicProject(project);
  const connection = await loadOrNotFound(() => app.getProjectRepositoryConnection(projectSlug, viewerId));
  const canConnect = viewerId ? (await app.capabilitiesFor(viewerId, project)).has('repo.connect') : false;
  const callbackStatus = (await searchParams).github;
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  const tasksHref = `/p/${project.slug}/tasks`;
  const proposalsHref = `/p/${project.slug}/proposals`;
  const publicHref = `/projects/${project.slug}`;
  // Readiness comes from saved task status only; no repository or license fact is read here.
  const readiness = taskReadiness(tasks);

  // The one next step for this viewer, from what is known: member, signed in, or anonymous.
  const nextStep = membership ? (
    <Link href={tasksHref} className="td-btn td-btn-primary td-btn-sm">
      <Icon name="check" size={14} />
      {readinessAction(readiness)}
    </Link>
  ) : user ? (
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
            {user ? (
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
              {membership ? <Tag tone="accent">You: {roleLabel(membership.role)}</Tag> : null}
            </>
          }
          actions={nextStep}
        />

        <div className="mt-6 rounded-lg border border-[var(--border)] p-4">
          <GitHubRepositoryConnection key={project.slug} projectSlug={project.slug}
            initialConnection={publicRepositoryConnection(connection)} canConnect={canConnect}
            enabled={process.env.GITHUB_CONNECTION_MODE === 'live'}
            {...(callbackStatus ? { callbackStatus } : {})} />
        </div>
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
                    const equal = isEqualWeightPolicy(proposal.pollPolicy);
                    return (
                      <li key={proposal.id} className="td-row">
                        <StatusDot kind="proposal" status={proposal.status} />
                        <div className="td-row-main">
                          <Link href={`/p/${project.slug}/proposals/${proposal.id}`} className="td-row-title">
                            {proposal.title}
                          </Link>
                          <p className="td-row-facts">
                            <span>
                              {proposal.status === 'VOTING'
                                ? proposal.voteOpenedAt !== null
                                  ? `Voting since ${formatMoment(proposal.voteOpenedAt)}`
                                  : 'Voting open'
                                : 'In discussion'}
                            </span>
                            <span>{equal ? 'Equal weights' : 'Weighted ballots'}</span>
                            {proposal.advisory ? <span>Recommendation saved</span> : null}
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
                  title={proposals.length === 0 ? 'No proposals yet.' : 'Nothing open right now.'}
                  body="Members propose what to build next and vote on it."
                  actions={
                    <Link href={user ? `/p/${project.slug}/proposals/new` : proposalsHref} className="td-btn td-btn-sm">
                      {user ? 'New proposal' : 'See proposals'}
                    </Link>
                  }
                />
              )}
            </Group>

            <Group id="work-title" title="Work" count={`${openTasks.length} open`} href={tasksHref} hrefLabel="All tasks">
              {openTasks.length > 0 ? (
                <>
                  <ProjectWorkListTasks slug={project.slug} tasks={openTasks.slice(0, 8)} />
                  {openTasks.length > 8 ? (
                    <p className="td-more">Showing 8 of {plural(openTasks.length, 'open task')}.</p>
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
              count={plural(activeRuns.length, 'active run')}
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
                            {titleOf(run.taskId)}
                          </Link>
                          <p className="td-row-sub font-mono">{run.branch ?? 'No branch yet'}</p>
                        </div>
                        <div className="td-row-meta">
                          <StatusTag kind="run" status={run.status} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  {runs.length > shownRuns.length ? (
                    <p className="td-more">Showing {shownRuns.length} of {plural(runs.length, 'run')}, active first.</p>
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
                  {pulls.length > shownPulls.length ? (
                    <p className="td-more">
                      Showing {shownPulls.length} of {plural(pulls.length, 'pull request')}, highest number first.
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
                  {releases.length > shownReleases.length ? (
                    <p className="td-more">
                      Showing {shownReleases.length} of {plural(releases.length, 'release')}.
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
                <dd>{openTasks.length}</dd>
                <dt>Build slots</dt>
                <dd>
                  {buildSlots.activeCount} of {buildSlots.max} in use
                </dd>
                <dt>Active runs</dt>
                <dd>{activeRuns.length}</dd>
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
            <ProjectPeople slug={project.slug} members={members} />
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
