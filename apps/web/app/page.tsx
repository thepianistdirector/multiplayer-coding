import type { AppContract, Project, ProjectWorkspaceView, ProposalSummary, ScopedProposalView, TaskSummary } from '@multiplayer/server';
import type { Viewer } from '../components/tanduna/Frame';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import { DEMO_EXAMPLE_SLUGS, PREPARED_CAMPAIGN_SLUGS } from '../components/tanduna/LandingCampaignArt';
import type { StageCampaign, StageState, StageStory } from '../components/tanduna/LandingCampaignStage';
import { parseBlocks } from '../components/tanduna/PlainMarkdown';
import type { Presentation } from '../components/tanduna/Showcase';
import { isOpenProposal, isOpenTask } from '../components/tanduna/labels';
import { currentActor } from '../lib/actor';
import { getApp } from '../lib/app-instance';
import { formatTokenRange } from '../lib/poll-form';
import { getScopedChannel, getScopedProposalView, listProjectProposals, listProjectPulls, listProjectReleases, listProjectTasks, loadProjectWorkspace } from '../lib/scoped';

/** Saved public rows behind one featured project. Read anonymously; nothing is invented. */
type Loaded = {
  project: Project;
  proposals: ProposalSummary[];
  tasks: TaskSummary[];
  workspace: ProjectWorkspaceView;
  /** Full poll views for a bounded, stably ordered subset of the proposals: planning polls first. */
  views: ScopedProposalView[];
};

/** Full poll views read per project. */
const VIEW_LIMIT = 6;

/**
 * Which saved public rows may appear on the landing, and as what. Only the four
 * prepared open-source plans are featured; only the four named seed records may
 * stand in as examples when none of them is saved. Any other public record stays
 * on Explore. Nothing about kind, license, links or repositories is inferred: a
 * Public setting on Tanduna is visibility, not eligibility.
 */
function selectFeatured(publicProjects: Project[]): { projects: Project[]; state: StageState } {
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
  const campaigns = loaded.map((entry) => toStageCampaign(entry, featured.state));
  const presentation = await choosePresentation(app, loaded);
  const preparing = featured.state === 'preparing';
  const showcaseCaption = presentation
    ? preparing
      ? `A planning poll from ${presentation.project.name}. Every control opens the real page.`
      : `A poll from ${presentation.project.name}, a seed example.`
    : undefined;

  return <LandingPresentation viewer={viewer} campaigns={campaigns} presentation={presentation} preparing={preparing} showcaseCaption={showcaseCaption} featuredState={featured.state} />;
}

/**
 * Saved rows behind a featured project, read anonymously so only public data is
 * used. Every list is checked against the project it was requested for: a task
 * must carry this project's id and each scoped read must name this project's
 * slug. Anything else is dropped and logged rather than shown under the wrong
 * name, so a link on the landing can never point at another project.
 */
async function loadCampaign(app: AppContract, project: Project): Promise<Loaded> {
  const [taskList, proposalList, workspace] = await Promise.all([
    listProjectTasks(app, project.slug, null),
    listProjectProposals(app, project.slug, null),
    loadProjectWorkspace(app, project.slug, null),
  ]);
  const tasks = sameProject('tasks', project, taskList.project)
    ? taskList.tasks.filter((task) => {
        const ok = task.projectId === project.id;
        if (!ok) console.warn(`[landing] task ${task.id} listed under ${project.slug} belongs to project ${task.projectId}`);
        return ok;
      })
    : [];
  const proposals = sameProject('proposals', project, proposalList.project) ? proposalList.proposals : [];
  // The summary list carries no timestamp and no promised order, so the bound is
  // applied to a stable order: planning polls first, then the rest, each sorted by id.
  const chosen = [...proposals].sort(compareProposals).slice(0, VIEW_LIMIT);
  const views: ScopedProposalView[] = [];
  for (const proposal of chosen) {
    const view = await getScopedProposalView(app, project.slug, proposal.id, null);
    if (sameProject(`poll ${proposal.id}`, project, view.project)) views.push(view);
  }
  return { project, proposals, tasks, workspace, views };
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

/**
 * Story blocks from the saved description: up to two paragraphs with the heading
 * that introduced them. A first paragraph that only repeats the tagline is skipped.
 * The text keeps its inline Markdown; the stage renders it through the shared
 * inline pass, so saved links and code read as links and code there too.
 */
function storyBlocks(project: Project): StageStory[] {
  const blocks = parseBlocks(project.descriptionMarkdown);
  const tagline = project.tagline.trim().toLowerCase();
  const story: StageStory[] = [];
  let heading: string | null = null;
  for (const block of blocks) {
    if (block.kind === 'heading') {
      heading = block.text;
      continue;
    }
    const text = (block.kind === 'list' ? block.items.join(' · ') : block.text).trim();
    if (text && text.toLowerCase() !== tagline) story.push({ heading, text });
    heading = null;
    if (story.length === 2) break;
  }
  return story;
}

/** Every link in a stage campaign is built here, from this entry's project slug and nothing else. */
function toStageCampaign(entry: Loaded, state: StageState): StageCampaign {
  const { project, proposals, tasks, workspace, views } = entry;
  const slug = project.slug;
  // Planned work is every saved task that is not done or cancelled.
  const planned = tasks.filter((task) => isOpenTask(task.status));
  // Planning polls are proposals still in DISCUSSION or VOTING; each poll page shows its own real status.
  const planningPolls = proposals.filter((proposal) => isOpenProposal(proposal.status)).length;
  const owner = workspace.members.find((member) => member.role === 'OWNER')?.displayName ?? null;
  // The next decision is the first planning poll in the stable order; failing that, the richest saved poll.
  const nextView =
    views.find((view) => isOpenProposal(view.proposal.status)) ?? [...views].sort(compareViews)[0] ?? null;
  return {
    slug,
    name: project.name,
    tagline: project.tagline,
    owner,
    state,
    href: `/projects/${slug}`,
    tasksHref: `/p/${slug}/tasks`,
    story: storyBlocks(project),
    poll: nextView
      ? {
          title: nextView.proposal.title,
          status: nextView.proposal.status,
          href: `/p/${slug}/proposals/${nextView.proposal.id}`,
          options: nextView.options.map((option) => ({
            label: option.label,
            estimate: option.estimatedTokens
              ? formatTokenRange(option.estimatedTokens.min, option.estimatedTokens.max)
              : null,
          })),
        }
      : null,
    tasks: planned.slice(0, 4).map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      revision: task.revision,
      acceptance: [...task.acceptanceCriteria],
      // Public task page; the Markdown attachment stays on the implemented brief route.
      href: `/projects/${slug}/tasks/${task.id}`,
      briefHref: `/p/${slug}/tasks/${task.id}/brief`,
    })),
    plannedTasks: planned.length,
    planningPolls,
    members: workspace.members.length,
  };
}

/**
 * How much a poll shows a visitor: structured options with estimates and risks
 * first, then a recorded recommendation, then an open vote, then turnout. No poll
 * is chosen by id; the richest public one wins wherever it lives.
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
  const { project, workspace } = entry;
  const [pullList, releaseList] = await Promise.all([
    listProjectPulls(app, project.slug, null),
    listProjectReleases(app, project.slug, null),
  ]);
  // The channel with the most messages carries the discussion facts inside the showcase.
  let thread: Presentation['thread'] = null;
  for (const channel of workspace.channels.slice(0, 4)) {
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
    channels: workspace.channels,
    memberCount: workspace.members.length,
    view,
    thread,
    tasks: entry.tasks,
    pulls: pullList.pulls,
    releases: releaseList.releases,
  };
}
