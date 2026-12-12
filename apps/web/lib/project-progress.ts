import { DomainError } from '@multiplayer/domain';
import type { AppContract, Project, ProjectActivity, ProjectMedia, ProjectProgress, TaskProgressCounts } from '@multiplayer/server';
import type { ProgressCounts, ProgressSummary } from '../components/tanduna/ProjectProgress';

/** Explicit display projection: saved provenance and backend project records stay on the server. */
export function progressCountsDisplay(counts: TaskProgressCounts): ProgressCounts {
  return { total: counts.total, done: counts.done, active: counts.active, blocked: counts.blocked, cancelled: counts.cancelled };
}

export function projectProgressDisplay(value: ProjectProgress): ProgressSummary {
  const links = value.linkedPulls;
  return {
    ...(links ? { linkedPulls: {
      total: links.total, open: links.open, drafts: links.drafts, merged: links.merged, closed: links.closed,
      authors: links.authors, unknownAuthors: links.unknownAuthors, openPassed: links.openPassed,
      openBounced: links.openBounced, reviewable: links.reviewable, oldestPass: links.oldestPass,
      ciPassed: links.ciPassed, quests: links.quests,
    } } : {}),
    progress: progressCountsDisplay(value.progress),
    waves: { total: value.waves.total, done: value.waves.done },
    originalTaskCount: value.originalBaseline?.taskCount ?? null,
  };
}

/**
 * Public discovery cards in one backend read: anonymous progress, availability, activity and cover.
 * A project that stopped being discoverable after search gets null for each value.
 */
export async function loadPublicDiscoveryCards(
  app: Pick<AppContract, 'listPublicProjectCards'>,
  projects: Pick<Project, 'id'>[],
): Promise<{
  available: Record<string, number | null>;
  covers: Record<string, ProjectMedia | null>;
  progress: Record<string, ProgressSummary | null>;
  activity: Record<string, ProjectActivity | null>;
}> {
  const available: Record<string, number | null> = {};
  const activity: Record<string, ProjectActivity | null> = {};
  const covers: Record<string, ProjectMedia | null> = {};
  const progress: Record<string, ProgressSummary | null> = {};
  for (const project of projects) {
    available[project.id] = null;
    covers[project.id] = null;
    progress[project.id] = null;
    activity[project.id] = null;
  }
  if (!projects.length) return { covers, progress, activity, available };
  for (const card of await app.listPublicProjectCards(projects.map((project) => project.id))) {
    const id = card.progress.project.id;
    if (!Object.hasOwn(progress, id)) throw new Error('Discovery card identity mismatch');
    available[id] = card.available;
    covers[id] = card.cover?.projectId === id && card.cover.position === 0 ? card.cover : null;
    progress[id] = projectProgressDisplay(card.progress);
    activity[id] = card.activity;
  }
  return { covers, progress, activity, available };
}

/** Discovery reads every visible result with at most four scoped reads in flight. */
export async function loadDiscoveryProgress(
  app: Pick<AppContract, 'getProjectProgress'>,
  projects: Pick<Project, 'id' | 'slug' | 'visibility'>[],
  viewerId: string | null,
): Promise<Record<string, ProgressSummary | null>> {
  const values: Record<string, ProgressSummary | null> = {};
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, projects.length) }, async () => {
    while (next < projects.length) {
      const project = projects[next++];
      if (!project) continue;
      try {
        // Public cards use the anonymous scope even for a signed-in maintainer.
        const result = await app.getProjectProgress(project.slug, project.visibility === 'PUBLIC' ? null : viewerId);
        if (result.project.id !== project.id || result.project.slug !== project.slug) throw new Error('Project progress identity mismatch');
        values[project.id] = projectProgressDisplay(result);
      } catch (error) {
        // A project may cease to be visible after the search result was read.
        if (!(error instanceof DomainError) || error.code !== 'NOT_FOUND') throw error;
        values[project.id] = null;
      }
    }
  }));
  return values;
}
