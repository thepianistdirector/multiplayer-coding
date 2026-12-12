import { loadDiscoveryProgress, loadPublicDiscoveryCards } from '../../lib/project-progress';
import { DiscoveryCampaigns } from '../../components/tanduna/DiscoveryCampaigns';
import { SiteFrame } from '../../components/tanduna/Frame';
import { currentActor } from '../../lib/actor';
import { getApp } from '../../lib/app-instance';
import { firstParam, isPublicProject } from '../../lib/campaign-discovery';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Projects · Tanduna' };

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
  const [cards, otherProgress] = await Promise.all([
    loadPublicDiscoveryCards(app, publicProjects),
    loadDiscoveryProgress(app, otherProjects, viewerId),
  ]);
  const covers = cards.covers;
  const progressByProject = { ...cards.progress, ...otherProgress };
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;

  return (
    <SiteFrame viewer={viewer}>
      <DiscoveryCampaigns
        publicProjects={publicProjects}
        otherProjects={otherProjects}
        covers={covers}
        progressByProject={progressByProject}
        activityByProject={cards.activity}
        availableByProject={cards.available}
        kinds={kinds}
        categories={categories}
        filters={{ q, kind, category, sort }}
        viewer={Boolean(user)}
      />
    </SiteFrame>
  );
}
