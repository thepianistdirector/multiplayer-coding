import { connection } from 'next/server';
import type { AppContract, Project, ScopedProposalView } from '@multiplayer/server';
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
  type LandingCampaign,
  type LandingState,
} from '../lib/landing-campaigns';
import { compareProposals, loadFeaturedCampaigns, readBusiestThread, type LoadedCampaign } from '../lib/landing-featured';
import { cachedPublicRead } from '../lib/public-read-cache';
import { countOpenQuests, openQuestCount } from '../lib/quest-board';
import { listProjectPulls, listProjectReleases } from '../lib/scoped';

function selectFeatured(publicProjects: Project[]): { projects: Project[]; state: LandingState } {
  const bySlug = new Map(publicProjects.map((project) => [project.slug, project]));
  const pick = (slugs: readonly string[]) =>
    slugs.map((slug) => bySlug.get(slug)).filter((project): project is Project => project !== undefined);
  const prepared = pick(PREPARED_CAMPAIGN_SLUGS);
  if (prepared.length > 0) return { projects: prepared, state: 'preparing' };
  return { projects: pick(DEMO_EXAMPLE_SLUGS), state: 'example' };
}

async function viewerOrNull(): Promise<Viewer> {
  try {
    const user = await currentActor();
    return user ? { displayName: user.displayName, username: user.username } : null;
  } catch {
    return null;
  }
}

/**
 * The landing explains Tanduna even when live data cannot be read (for example, the database
 * refuses connections): it renders without counts or projects and says so, instead of a 500.
 */
export default async function LandingPage() {
  // Request-time rendering, outside both catches: the fallback below must never be prerendered
  // at build time, and the catches must not swallow the dynamic-rendering signal.
  await connection();
  const viewer = await viewerOrNull();
  try {
    return await liveLanding(viewer);
  } catch (error) {
    console.error('Landing rendered without live data', error);
    return <LandingPresentation viewer={viewer} campaigns={[]} state="example" presentation={null} totals={{ projects: 0, quests: null }} unavailable />;
  }
}

async function liveLanding(viewer: Viewer) {
  const app = await getApp();
  // Anonymous data only (the viewer is applied below), so one answer can serve every visitor
  // for a few seconds instead of each visit reading every featured project from Postgres.
  // The open-quest count has its own cached read, shared with /quests, so it ages only once.
  const { projects, ...data } = await cachedPublicRead('landing', () => loadLandingData(app));
  const quests = projects > 0 ? await countOpenQuests(app) : { total: 0, capped: false };
  const count = quests.total > 0 ? openQuestCount(quests.total, quests.capped) : null;
  return <LandingPresentation viewer={viewer} {...data} totals={{ projects, quests: count }} />;
}

async function loadLandingData(app: AppContract) {
  // Anonymous enumeration on purpose: the landing only ever reads publicly discoverable projects.
  const publicProjects = await app.searchProjects(null);
  const featured = selectFeatured(publicProjects);
  // Every featured project is read at once (a fixed list of at most six). Each
  // project's rows are still checked against that project before they are kept,
  // and the result keeps the featured order, so no entry can carry another
  // project's tasks, polls or links.
  const loaded = await loadFeaturedCampaigns(app, featured.projects);
  const campaigns = loaded.map((entry) => toCampaign(entry, featured.state));
  const presentation = await choosePresentation(app, loaded);

  return {
    campaigns,
    state: featured.state,
    presentation,
    projects: publicProjects.length,
  };
}

/** Every link in a campaign is built here, from this entry's project slug and nothing else. */
function toCampaign(entry: LoadedCampaign, state: LandingState): LandingCampaign {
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
    cover: entry.cover,
    name: project.name,
    tagline: project.tagline,
    owner,
    state,
    category: project.category,
    href: `/projects/${slug}`,
    tasksHref: `/p/${slug}/tasks`,
    excerpt: excerpt === project.tagline ? '' : excerpt,
    plan: { done: entry.projectProgress.progress.done, active: entry.projectProgress.progress.active, total: entry.projectProgress.progress.total, open: entry.projectProgress.progress.total - entry.projectProgress.progress.done - entry.projectProgress.progress.active },
    originalTaskCount: entry.projectProgress.originalBaseline?.taskCount ?? null,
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
 * already loaded. Pulls, releases and the busiest of the first four channels are
 * read for the chosen project only, all with a null viewer and all at once.
 */
async function choosePresentation(app: AppContract, loaded: LoadedCampaign[]): Promise<Presentation | null> {
  let best: { entry: LoadedCampaign; view: ScopedProposalView } | null = null;
  for (const entry of loaded) {
    for (const view of entry.views) {
      if (!best || compareViews(view, best.view) < 0) best = { entry, view };
    }
  }
  if (!best) return null;
  const { entry, view } = best;
  const { project } = entry;
  const [pullList, releaseList, thread] = await Promise.all([
    listProjectPulls(app, project.slug, null),
    listProjectReleases(app, project.slug, null),
    readBusiestThread(app, project, entry.channels),
  ]);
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
