import type { AppContract, Project, ProposalSummary, ScopedProposalView, TaskSummary } from '@multiplayer/server';
import type { Viewer } from '../components/tanduna/Frame';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import type { Presentation } from '../components/tanduna/Showcase';
import { isOpenProposal, isOpenTask } from '../components/tanduna/labels';
import { currentActor } from '../lib/actor';
import { getApp } from '../lib/app-instance';
import { firstStoryParagraph } from '../lib/campaign-discovery';
import {
  DEMO_EXAMPLE_SLUGS,
  PREPARED_CAMPAIGN_SLUGS,
  planProgress,
  type LandingCampaign,
  type LandingState,
} from '../lib/landing-campaigns';
import { getScopedChannel, getScopedProposalView, listProjectProposals, listProjectPulls, listProjectReleases, listProjectTasks, loadProjectWorkspace } from '../lib/scoped';

/** Saved public rows behind one featured project. Read anonymously; nothing is invented. */
type Loaded = {
  project: Project;
  proposals: ProposalSummary[];
  tasks: TaskSummary[];
  members: number;
  owner: string | null;
  channels: Awaited<ReturnType<typeof loadProjectWorkspace>>['channels'];
  releases: number;
  /** Full poll views for a bounded, stably ordered subset of the proposals: open polls first. */
  views: ScopedProposalView[];
};

/** Full poll views read per project. */
const VIEW_LIMIT = 4;

function selectFeatured(publicProjects: Project[]): { projects: Project[]; state: LandingState } {
  const bySlug = new Map(publicProjects.map((project) => [project.slug, project]));
  const pick = (slugs: readonly string[]) =>
    slugs.map((slug) => bySlug.get(slug)).filter((project): project is Project => project !== undefined);
  const prepared = pick(PREPARED_CAMPAIGN_SLUGS);
  if (prepared.length > 0) return { projects: prepared, state: 'preparing' };
  return { projects: pick(DEMO_EXAMPLE_SLUGS), state: 'example' };
}

export default async function LandingPage() {
  const app = await getApp();
  const user = await currentActor();
  const viewer: Viewer = user ? { displayName: user.displayName, username: user.username } : null;
  // Anonymous enumeration on purpose: the landing only ever reads publicly discoverable projects.
  const publicProjects = await app.searchProjects(null);
  const featured = selectFeatured(publicProjects);
  // One project at a time, in the featured order: each project's rows are read and
  // checked against that project before the next one starts, so no entry can carry
  // another project's tasks, polls or links.
  const loaded: Loaded[] = [];
  for (const project of featured.projects) loaded.push(await loadCampaign(app, project));
  const campaigns = loaded.map((entry) => toCampaign(entry, featured.state));
  const presentation = await choosePresentation(app, loaded);

  return (
    <LandingPresentation
      viewer={viewer}
      campaigns={campaigns}
      state={featured.state}
      presentation={presentation}
      totals={{
        projects: publicProjects.length,
        tasks: campaigns.reduce((sum, campaign) => sum + campaign.plan.open + campaign.plan.active, 0),
        decisions: campaigns.reduce((sum, campaign) => sum + campaign.openDecisions, 0),
      }}
    />
  );
}

/**
 * Saved rows behind a featured project, read anonymously so only public data is
 * used. Every list is checked against the project it was requested for: a task
 * must carry this project's id and each scoped read must name this project's
 * slug. Anything else is dropped and logged rather than shown under the wrong
 * name, so a link on the landing can never point at another project.
 */
async function loadCampaign(app: AppContract, project: Project): Promise<Loaded> {
  const [taskList, proposalList, workspace, releaseList] = await Promise.all([
    listProjectTasks(app, project.slug, null),
    listProjectProposals(app, project.slug, null),
    loadProjectWorkspace(app, project.slug, null),
    listProjectReleases(app, project.slug, null),
  ]);
  const tasks = sameProject('tasks', project, taskList.project)
    ? taskList.tasks.filter((task) => {
        const ok = task.projectId === project.id;
        if (!ok) console.warn(`[landing] task ${task.id} listed under ${project.slug} belongs to project ${task.projectId}`);
        return ok;
      })
    : [];
  const proposals = sameProject('proposals', project, proposalList.project) ? proposalList.proposals : [];
  const chosen = [...proposals].sort(compareProposals).slice(0, VIEW_LIMIT);
  const views: ScopedProposalView[] = [];
  for (const proposal of chosen) {
    const view = await getScopedProposalView(app, project.slug, proposal.id, null);
    if (sameProject(`poll ${proposal.id}`, project, view.project)) views.push(view);
  }
  return {
    project,
    proposals,
    tasks,
    members: workspace.members.length,
    owner: workspace.members.find((member) => member.role === 'OWNER')?.displayName ?? null,
    channels: workspace.channels,
    releases: releaseList.releases.length,
    views,
  };
}

/** True when a scoped read came back for the project it was requested for; otherwise logs and returns false. */
function sameProject(what: string, requested: Project, returned: Pick<Project, 'slug'> | undefined): boolean {
  if (!returned || returned.slug === requested.slug) return true;
  console.warn(`[landing] ${what} for ${requested.slug} came back for ${returned.slug}; dropped`);
  return false;
}

/** DISCUSSION or VOTING before closed; ties broken by id so the pick never depends on list order. */
function compareProposals(a: ProposalSummary, b: ProposalSummary): number {
  const openA = isOpenProposal(a.status) ? 0 : 1;
  const openB = isOpenProposal(b.status) ? 0 : 1;
  return openA - openB || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Every link in a campaign is built here, from this entry's project slug and nothing else. */
function toCampaign(entry: Loaded, state: LandingState): LandingCampaign {
  const { project, proposals, tasks, members, owner, releases, views } = entry;
  const slug = project.slug;
  const open = tasks.filter((task) => isOpenTask(task.status));
  // Only DISCUSSION or VOTING proposals are open decisions. The richest open poll
  // view leads; otherwise the first open summary by id. A closed proposal is never
  // offered as the next decision or counted as open.
  const openProposals = proposals.filter((proposal) => isOpenProposal(proposal.status)).sort(compareProposals);
  const openViews = views.filter((view) => isOpenProposal(view.proposal.status)).sort(compareViews);
  const nextView = openViews[0] ?? null;
  const nextOpen = openProposals[0] ?? null;
  const excerpt = firstStoryParagraph(project.descriptionMarkdown, project.tagline);
  return {
    slug,
    name: project.name,
    tagline: project.tagline,
    owner,
    state,
    category: project.category,
    href: `/projects/${slug}`,
    tasksHref: `/p/${slug}/tasks`,
    excerpt: excerpt === project.tagline ? '' : excerpt,
    plan: planProgress(tasks),
    members,
    releases,
    openDecisions: openProposals.length,
    nextDecision: nextView
      ? { title: nextView.proposal.title, status: nextView.proposal.status, href: `/p/${slug}/proposals/${nextView.proposal.id}` }
      : nextOpen
        ? { title: nextOpen.title, status: nextOpen.status, href: `/p/${slug}/proposals/${nextOpen.id}` }
        : null,
    nextTasks: open.slice(0, 3).map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      href: `/projects/${slug}/tasks/${task.id}`,
    })),
  };
}

/**
 * How much a poll shows a visitor: structured options with estimates and risks
 * first, then a recorded recommendation, then an open vote, then turnout.
 */
function pollScore(view: ScopedProposalView): number {
  const { options, proposal } = view;
  const anyEstimate = options.some((option) => option.estimatedTokens !== null);
  const anyRisk = options.some((option) => option.risks.length > 0);
  const structured = options.some((option) => option.explanation.trim().length > 0);
  const status = proposal.status;
  return (
    (anyEstimate ? 100 : 0) +
    (structured ? 50 : 0) +
    (anyRisk ? 20 : 0) +
    (proposal.advisory ? 20 : 0) +
    (status === 'VOTING' ? 10 : status === 'DISCUSSION' ? 6 : 0) +
    Math.min(view.totalVotes, 5) +
    Math.min(options.length, 4)
  );
}

/** Richest first; equal scores fall back to the proposal id so the pick is stable across renders. */
function compareViews(a: ScopedProposalView, b: ScopedProposalView): number {
  return pollScore(b) - pollScore(a) || (a.proposal.id < b.proposal.id ? -1 : a.proposal.id > b.proposal.id ? 1 : 0);
}

/**
 * Richest public poll across the featured projects, reusing the poll views
 * already loaded. Pulls, releases and the busiest channel are read for the
 * chosen project only, all with a null viewer.
 */
async function choosePresentation(app: AppContract, loaded: Loaded[]): Promise<Presentation | null> {
  let best: { entry: Loaded; view: ScopedProposalView } | null = null;
  for (const entry of loaded) {
    for (const view of entry.views) {
      if (!best || compareViews(view, best.view) < 0) best = { entry, view };
    }
  }
  if (!best) return null;
  const { entry, view } = best;
  const { project } = entry;
  const [pullList, releaseList] = await Promise.all([
    listProjectPulls(app, project.slug, null),
    listProjectReleases(app, project.slug, null),
  ]);
  let thread: Presentation['thread'] = null;
  for (const channel of entry.channels.slice(0, 4)) {
    const { messages } = await getScopedChannel(app, project.slug, channel.id, null);
    if (!thread || messages.length > thread.messages.length) thread = { channel, messages };
  }
  if (thread && thread.messages.length === 0) thread = null;
  return {
    project: {
      slug: project.slug,
      name: project.name,
      tagline: project.tagline,
      kind: project.kind,
      visibility: project.visibility,
    },
    channels: entry.channels,
    memberCount: entry.members,
    view,
    thread,
    tasks: entry.tasks,
    pulls: pullList.pulls,
    releases: releaseList.releases,
  };
}
