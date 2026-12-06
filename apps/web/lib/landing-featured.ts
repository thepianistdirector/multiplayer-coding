/**
 * Anonymous reads behind the featured projects on the landing.
 *
 * Every read here uses a null viewer, so only publicly readable rows are ever
 * used. The featured set is a fixed list of at most six slugs, each project
 * reads at most VIEW_LIMIT poll views and at most CHANNEL_LIMIT channels, so the
 * fan-out is bounded by constants, not by data.
 *
 * Reads that do not depend on each other start together. The order of the
 * results is the order of the inputs, never the order in which the app answered,
 * and every scoped read is still checked against the project it was requested
 * for before it is kept. A rejected read rejects the whole load, exactly as the
 * earlier one-at-a-time loop did; nothing is swallowed or substituted.
 */
import type { AppContract, ProjectProgress, ProjectMedia, Project, ProposalSummary, ScopedProposalView, TaskSummary } from '@multiplayer/server';
import { isOpenProposal } from '../components/tanduna/labels';
import {
  getScopedChannel,
  getScopedProposalView,
  listProjectProposals,
  listProjectReleases,
  listProjectTasks,
  loadProjectWorkspace,
} from './scoped';

/** Saved public rows behind one featured project. Read anonymously; nothing is invented. */
export type LoadedCampaign = {
  cover: ProjectMedia | null;
  projectProgress: ProjectProgress;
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

/** The busiest of a project's first channels, with its messages. */
export type BusiestThread = {
  channel: LoadedCampaign['channels'][number];
  messages: Awaited<ReturnType<typeof getScopedChannel>>['messages'];
};

/** Full poll views read per project. */
export const VIEW_LIMIT = 4;

/** Channels read when choosing the presentation thread. */
export const CHANNEL_LIMIT = 4;

/**
 * Every featured project at once, in the given order. Each project's reads are
 * independent of every other project's, so none waits for an earlier one to
 * finish; the output keeps the featured order regardless of which answers first.
 */
export function loadFeaturedCampaigns(app: AppContract, projects: readonly Project[]): Promise<LoadedCampaign[]> {
  return Promise.all(projects.map((project) => loadCampaign(app, project)));
}

/**
 * Saved rows behind a featured project, read anonymously so only public data is
 * used. Every list is checked against the project it was requested for: a task
 * must carry this project's id and each scoped read must name this project's
 * slug. Anything else is dropped and logged rather than shown under the wrong
 * name, so a link on the landing can never point at another project.
 *
 * The task, workspace and release reads start together with the proposal read;
 * the poll views start as soon as the proposal list is known, without waiting
 * for the other three.
 */
export async function loadCampaign(app: AppContract, project: Project): Promise<LoadedCampaign> {
  const [taskList, workspace, releaseList, polls, images, projectProgress] = await Promise.all([
    listProjectTasks(app, project.slug, null),
    loadProjectWorkspace(app, project.slug, null),
    listProjectReleases(app, project.slug, null),
    listProjectProposals(app, project.slug, null).then((proposalList) => readSelectedPolls(app, project, proposalList)),
    app.listProjectMedia(project.slug, null),
    app.getProjectProgress(project.slug, null),
  ]);
  if (projectProgress.project.id !== project.id || projectProgress.project.slug !== project.slug) throw new Error('Project progress identity mismatch');
  const tasks = sameProject('tasks', project, taskList.project)
    ? taskList.tasks.filter((task) => {
        const ok = task.projectId === project.id;
        if (!ok) console.warn(`[landing] task ${task.id} listed under ${project.slug} belongs to project ${task.projectId}`);
        return ok;
      })
    : [];
  return {
    project,
    projectProgress,
    cover: images.find((image) => image.projectId === project.id && image.position === 0) ?? null,
    proposals: polls.proposals,
    tasks,
    members: workspace.members.length,
    owner: workspace.members.find((member) => member.role === 'OWNER')?.displayName ?? null,
    channels: workspace.channels,
    releases: releaseList.releases.length,
    views: polls.views,
  };
}

/**
 * The proposals that belong to this project and the full views of the chosen
 * subset: open polls first, ties by id, at most VIEW_LIMIT. All chosen views are
 * requested at once; the kept views follow the chosen order, and a view that
 * came back for another project is dropped and logged.
 */
async function readSelectedPolls(
  app: AppContract,
  project: Project,
  proposalList: Awaited<ReturnType<typeof listProjectProposals>>,
): Promise<{ proposals: ProposalSummary[]; views: ScopedProposalView[] }> {
  const proposals = sameProject('proposals', project, proposalList.project) ? proposalList.proposals : [];
  const chosen = [...proposals].sort(compareProposals).slice(0, VIEW_LIMIT);
  const read = await Promise.all(chosen.map((proposal) => getScopedProposalView(app, project.slug, proposal.id, null)));
  const views: ScopedProposalView[] = [];
  chosen.forEach((proposal, index) => {
    const view = read[index];
    if (view && sameProject(`poll ${proposal.id}`, project, view.project)) views.push(view);
  });
  return { proposals, views };
}

/**
 * The channel with the most messages among the project's first CHANNEL_LIMIT
 * channels, read anonymously and all at once. Ties keep the earlier channel, as
 * the one-at-a-time loop did. Null when there are no channels or none has a
 * message.
 */
export async function readBusiestThread(
  app: AppContract,
  project: Pick<Project, 'slug'>,
  channels: LoadedCampaign['channels'],
): Promise<BusiestThread | null> {
  const first = channels.slice(0, CHANNEL_LIMIT);
  const read = await Promise.all(first.map((channel) => getScopedChannel(app, project.slug, channel.id, null)));
  let thread: BusiestThread | null = null;
  for (let index = 0; index < first.length; index += 1) {
    const channel = first[index];
    const result = read[index];
    if (!channel || !result) continue;
    const { messages } = result;
    if (!thread || messages.length > thread.messages.length) thread = { channel, messages };
  }
  if (thread && thread.messages.length === 0) return null;
  return thread;
}

/** True when a scoped read came back for the project it was requested for; otherwise logs and returns false. */
export function sameProject(what: string, requested: Project, returned: Pick<Project, 'slug'> | undefined): boolean {
  if (!returned || returned.slug === requested.slug) return true;
  console.warn(`[landing] ${what} for ${requested.slug} came back for ${returned.slug}; dropped`);
  return false;
}

/** DISCUSSION or VOTING before closed; ties broken by id so the pick never depends on list order. */
export function compareProposals(a: ProposalSummary, b: ProposalSummary): number {
  const openA = isOpenProposal(a.status) ? 0 : 1;
  const openB = isOpenProposal(b.status) ? 0 : 1;
  return openA - openB || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
