import { projectProgressDisplay } from '../../../lib/project-progress';
import { ProjectOverviewPresentation } from '../../../components/tanduna/ProjectOverviewPresentation';
import { publicRepositoryConnection } from '../../../lib/github-connection-handlers';
import { readinessLink, readinessSummary, taskReadiness } from '../../../components/tanduna/ProjectWorkList';
import { formatMoment } from '../../../components/tanduna/PollPolicy';
import { isOpenProposal, isOpenTask, isPublicProject } from '../../../components/tanduna/labels';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { isEqualWeightPolicy } from '../../../lib/poll-form';
import { isAvailableToClaim } from '../../../lib/task-filters';
import { listProjectHome, listProjectProposals, listProjectTasks, loadProjectWorkspace } from '../../../lib/scoped';

export default async function ProjectHome({ params, searchParams }: { params: Promise<{ projectSlug: string }>; searchParams: Promise<{ github?: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const { project, memberCount } = await loadOrNotFound(() => listProjectHome(app, projectSlug, viewerId));
  // Every query is viewer-scoped through the contract; any denial collapses to the shared 404.
  // Channels are listed in the sidebar; the overview reads the workspace only for the viewer's membership.
  // Published direction: one bounded header read, same viewer, existence only. No full plan getter.
  const [{ tasks }, { proposals }, { members }, { plans: planHeaders }, projectProgress] = await Promise.all([
    loadOrNotFound(() => listProjectTasks(app, projectSlug, viewerId)),
    loadOrNotFound(() => listProjectProposals(app, projectSlug, viewerId)),
    loadOrNotFound(() => loadProjectWorkspace(app, projectSlug, viewerId)),
    loadOrNotFound(() => app.listPublishedTaskPlanHeaders(projectSlug, viewerId, { limit: 1 })),
    loadOrNotFound(() => app.getProjectProgress(projectSlug, viewerId)),
  ]);
  const hasPublishedPlan = planHeaders.length > 0;

  const openTasks = tasks.filter((task) => isOpenTask(task.status));
  const openProposals = [...proposals].reverse().filter((proposal) => isOpenProposal(proposal.status));
  const isPublic = isPublicProject(project);
  const connection = await loadOrNotFound(() => app.getProjectRepositoryConnection(projectSlug, viewerId));
  const images = await loadOrNotFound(() => app.listProjectMedia(projectSlug, viewerId));
  const capabilities = viewerId ? await app.capabilitiesFor(viewerId, project) : null;
  const canConnect = capabilities?.has('repo.connect') ?? false;
  const canEditStory = isPublic && Boolean(capabilities?.has('project.configure'));
  const canEditDetails = viewerId ? await app.canEditProjectIdentity(viewerId, project.slug) : false;
  const callbackStatus = (await searchParams).github;
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  // Readiness comes from saved task status only; no repository or license fact is read here.
  const readiness = taskReadiness(tasks);
  // Claimable now: unclaimed Backlog or Ready, not awaiting publication. Same rule as the task list filter.
  const availableTasks = openTasks.filter(isAvailableToClaim);
  const nextTask = readinessLink(readiness, `/p/${project.slug}/tasks`);

  return <ProjectOverviewPresentation
    publishedProgress={projectProgressDisplay(projectProgress)}
    project={{ slug: project.slug, name: project.name, tagline: project.tagline, visibility: project.visibility, kind: project.kind, licenseSpdx: project.licenseSpdx, category: project.category }}
    signedIn={user !== null} membershipRole={membership?.role ?? null} isPublic={isPublic}
    memberCount={memberCount} readinessLabel={nextTask.label} readinessHref={nextTask.href}
    {...(tasks.length > 0 ? { readinessSummary: readinessSummary(readiness) } : {})}
    availableTasks={availableTasks.slice(0, 5)} availableCount={availableTasks.length}
    openTasks={openTasks.slice(0, 8)} openTaskCount={openTasks.length}
    openProposals={openProposals.map((proposal) => ({ id: proposal.id, title: proposal.title, status: proposal.status,
      equalWeights: isEqualWeightPolicy(proposal.pollPolicy), hasAdvisory: Boolean(proposal.advisory),
      voteLabel: proposal.status === 'VOTING' ? proposal.voteOpenedAt !== null ? `Voting since ${formatMoment(proposal.voteOpenedAt)}` : 'Voting open' : 'In discussion',
    }))} proposalCount={proposals.length} hasPublishedPlan={hasPublishedPlan}
    connection={publicRepositoryConnection(connection)} canConnect={canConnect} canEditStory={canEditStory}
    images={images} canEditImages={Boolean(capabilities?.has('project.configure'))} canEditDetails={canEditDetails}
    connectionEnabled={process.env.GITHUB_CONNECTION_MODE === 'live'} callbackStatus={callbackStatus ?? null}
  />;
}
