/**
 * What the home page reads, as an anonymous visitor: a fixed handful of reads however many
 * projects there are.
 */
import type { AppContract } from '@multiplayer/server';
import type { ProjectCardEntry } from '../components/tanduna/DiscoveryCampaigns';
import { loadPublicDiscoveryCards } from './project-progress';
import { orderedProjects } from './campaign-discovery';
import { cachedPublicRead } from './public-read-cache';
import { countOpenQuests } from './quest-board';

/** How many project cards the home page shows; /projects has all of them. */
const LANDING_PROJECTS = 6;

export type LandingData = {
  /** Every public project, not only the ones shown. */
  total: number;
  openQuests: number;
  readyQuests: number;
  /** A quest anyone can claim now, or null when there is none. */
  quest: { title: string; project: string; href: string } | null;
  /** The projects where something happened last, newest first. */
  projects: ProjectCardEntry[];
};

export async function loadLandingData(app: AppContract): Promise<LandingData> {
  // The open-quest count keeps its own cached read, shared with /quests, so it ages only once.
  const [live, openQuests] = await Promise.all([
    cachedPublicRead('landing', () => loadProjectsAndQuest(app)),
    countOpenQuests(app),
  ]);
  return { ...live, openQuests };
}

async function loadProjectsAndQuest(app: AppContract): Promise<Omit<LandingData, 'openQuests'>> {
  const [found, claimable] = await Promise.all([
    app.searchProjects(null),
    app.searchPublicQuests({ q: '', available: true, limit: 1, offset: 0 }),
  ]);
  const cards = await loadPublicDiscoveryCards(app, found);
  const next = claimable.quests[0];
  return {
    total: found.length,
    readyQuests: claimable.total,
    quest: next
      ? { title: next.task.title, project: next.project.name, href: `/projects/${next.project.slug}/quests/${next.task.id}` }
      : null,
    projects: orderedProjects(found, cards.activity)
      .slice(0, LANDING_PROJECTS)
      .map((project) => ({
        project,
        cover: cards.covers[project.id] ?? null,
        progress: cards.progress[project.id] ?? null,
        activity: cards.activity[project.id] ?? null,
        available: cards.available[project.id] ?? null,
      })),
  };
}
