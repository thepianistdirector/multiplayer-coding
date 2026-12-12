import type { Project } from '@multiplayer/server';
import { loadDiscoveryProgress, loadPublicDiscoveryCards } from '../../lib/project-progress';
import { ProjectCatalogue } from '../../components/tanduna/ProjectCatalogue';
import { currentActor } from '../../lib/actor';
import { navigationViewer } from '../../lib/navigation-viewer';
import { getApp } from '../../lib/app-instance';
import { firstParam, isPublicProject, orderedProjects, type ExploreFilters } from '../../lib/campaign-discovery';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Projects · Tanduna' };

function publicCard({ id, slug, name, tagline, category, kind, licenseSpdx }: Project) {
  return { id, slug, name, tagline, category, kind, licenseSpdx };
}

function otherCard({ id, slug, name, tagline, category, kind, visibility }: Project) {
  return { id, slug, name, tagline, category, kind, visibility };
}

function displayMap<T, U>(projects: Project[], values: Record<string, T | null>, select: (value: T, project: Project) => U) {
  return Object.fromEntries(projects.map((project) => {
    const { id } = project;
    const value = Object.hasOwn(values, id) ? values[id] : null;
    return [id, value == null ? null : select(value, project)] as const;
  }));
}

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = firstParam(params.q).trim();
  const kind = firstParam(params.kind);
  const category = firstParam(params.category);
  const sort = firstParam(params.sort) === 'name' ? 'name' : 'activity';
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const matches = await app.searchProjects(viewerId, q);
  const kinds = [...new Set(matches.map((project) => project.kind))].sort();
  const categories = [
    ...new Set(matches.map((project) => project.category).filter((item) => item.length > 0)),
  ].sort();
  const results = matches.filter(
    (project) => (!kind || project.kind === kind) && (!category || project.category === category),
  );
  // Public results are what anyone can read, whatever their kind or license; none is
  // a token campaign yet. Everything else the viewer may see (unlisted, private)
  // stays in the secondary section.
  const publicProjects = results.filter(isPublicProject);
  const otherProjects = results.filter((project) => !isPublicProject(project));
  // Public cards come from one batched read; only non-public results need per-viewer reads.
  const [cards, otherProgress, viewer] = await Promise.all([
    loadPublicDiscoveryCards(app, publicProjects),
    loadDiscoveryProgress(app, otherProjects, viewerId),
    navigationViewer(user),
  ]);
  const filters: ExploreFilters = { q, kind, category, sort };
  // Only display fields belonging to the result set cross the client boundary.
  const progress = displayMap(results, { ...cards.progress, ...otherProgress }, (value, project) => {
    const { progress, waves, originalTaskCount, linkedPulls } = value;
    return {
      progress: { total: progress.total, done: progress.done, active: progress.active, blocked: progress.blocked },
      waves: { total: waves.total, done: waves.done },
      originalTaskCount,
      ...(isPublicProject(project) && linkedPulls ? { linkedPulls: {
        total: linkedPulls.total, open: linkedPulls.open, merged: linkedPulls.merged, closed: linkedPulls.closed,
      } } : {}),
    };
  });
  return (
    <ProjectCatalogue
      publicProjects={orderedProjects(publicProjects, cards.activity, sort).map(publicCard)}
      otherProjects={otherProjects.map(otherCard)}
      covers={displayMap(publicProjects, cards.covers, ({ id, altText, isReference }) => ({ id, altText, isReference }))}
      progressByProject={progress}
      activityByProject={displayMap(publicProjects, cards.activity, ({ kind, at, taskId, questTitle }) => ({ kind, at, taskId, questTitle }))}
      availableByProject={displayMap(publicProjects, cards.available, (count) => count)}
      kinds={kinds}
      categories={categories}
      filters={filters}
      viewer={viewer}
      now={Date.now()}
    />
  );
}
