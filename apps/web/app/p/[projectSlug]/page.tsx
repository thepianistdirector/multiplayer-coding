import { ProjectOverviewPresentation } from '../../../components/tanduna/ProjectOverviewPresentation';
import { publicRepositoryConnection } from '../../../lib/github-connection-handlers';
import { readinessAction, taskReadiness } from '../../../components/tanduna/ProjectWorkList';
import { formatMoment } from '../../../components/tanduna/PollPolicy';
import { isActiveRun, isOpenProposal, isOpenTask, isPublicProject, roleRank } from '../../../components/tanduna/labels';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { isEqualWeightPolicy } from '../../../lib/poll-form';
import { listProjectBuildSlots, listProjectHome, listProjectProposals, listProjectPulls, listProjectReleases, listProjectTasks, loadProjectWorkspace } from '../../../lib/scoped';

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
  const images = await loadOrNotFound(() => app.listProjectMedia(projectSlug, viewerId));
  const capabilities = viewerId ? await app.capabilitiesFor(viewerId, project) : null;
  const canConnect = capabilities?.has('repo.connect') ?? false;
  const canEditStory = isPublic && Boolean(capabilities?.has('project.configure'));
  const callbackStatus = (await searchParams).github;
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  // Readiness comes from saved task status only; no repository or license fact is read here.
  const readiness = taskReadiness(tasks);

  return <ProjectOverviewPresentation
    project={{ slug: project.slug, name: project.name, tagline: project.tagline, visibility: project.visibility, kind: project.kind, licenseSpdx: project.licenseSpdx, category: project.category }}
    signedIn={user !== null} membershipRole={membership?.role ?? null} isPublic={isPublic}
    memberCount={memberCount} readinessLabel={readinessAction(readiness)}
    openTasks={openTasks.slice(0, 8)} openTaskCount={openTasks.length}
    openProposals={openProposals.map((proposal) => ({ id: proposal.id, title: proposal.title, status: proposal.status,
      equalWeights: isEqualWeightPolicy(proposal.pollPolicy), hasAdvisory: Boolean(proposal.advisory),
      voteLabel: proposal.status === 'VOTING' ? proposal.voteOpenedAt !== null ? `Voting since ${formatMoment(proposal.voteOpenedAt)}` : 'Voting open' : 'In discussion',
    }))} proposalCount={proposals.length}
    shownRuns={shownRuns.map((run) => ({ id: run.id, status: run.status, branch: run.branch, taskTitle: titleOf(run.taskId) }))}
    activeRunCount={activeRuns.length} runCount={runs.length}
    shownPulls={shownPulls} pullCount={pulls.length} shownReleases={shownReleases} releaseCount={releases.length}
    buildSlots={{ activeCount: buildSlots.activeCount, max: buildSlots.max }}
    members={[...members].sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.displayName.localeCompare(b.displayName)).map(({ userId, displayName, role, sponsored }) => ({ userId, displayName, role, sponsored }))}
    channels={channels.map(({ id, name }) => ({ id, name }))}
    connection={publicRepositoryConnection(connection)} canConnect={canConnect} canEditStory={canEditStory}
    images={images} canEditImages={Boolean(capabilities?.has('project.configure'))}
    connectionEnabled={process.env.GITHUB_CONNECTION_MODE === 'live'} callbackStatus={callbackStatus ?? null}
  />;
}
