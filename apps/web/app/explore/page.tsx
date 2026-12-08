import { loadNeedSummaries } from '../../lib/project-needs-form';
import { isFrameworkControlError } from '../../lib/conversation-form';
import { loadDiscoveryProgress, loadPublicDiscoveryCards } from '../../lib/project-progress';
import type { AppContract, Project, ScopedProposalView } from '@multiplayer/server';
import { DiscoveryCampaigns, type DiscoveryFeaturedProject } from '../../components/tanduna/DiscoveryCampaigns';
import { SiteFrame } from '../../components/tanduna/Frame';
import { isOpenProposal } from '../../components/tanduna/labels';
import { currentActor } from '../../lib/actor';
import { getApp } from '../../lib/app-instance';
import { firstParam, isPublicProject } from '../../lib/campaign-discovery';
import { getScopedProposalView, listProjectProposals, listPublicJams } from '../../lib/scoped';

function hasPlanningEstimate(view: ScopedProposalView): boolean {
  return view.options.some(
    (option) => option.estimatedTokens !== null || option.estimatedDeveloperMinutes !== null,
  );
}

async function loadFeaturedProject(
  app: AppContract,
  publicProjects: Project[],
  viewerId: string | null,
): Promise<DiscoveryFeaturedProject | null> {
  let fallback: DiscoveryFeaturedProject | null = publicProjects[0]
    ? { project: publicProjects[0], proposal: null }
    : null;

  const proposalGroups = await Promise.all(
    publicProjects.slice(0, 6).map(async (project) => ({
      project,
      proposals: [...(await listProjectProposals(app, project.slug, viewerId)).proposals].reverse(),
    })),
  );
  const candidates = proposalGroups.flatMap(({ project, proposals }) =>
    proposals.map((proposal) => ({ project, proposal })),
  );
  const ordered = candidates.filter(({ proposal }) => isOpenProposal(proposal.status)).slice(0, 10);

  for (const { project, proposal } of ordered) {
    const detail = await getScopedProposalView(app, project.slug, proposal.id, viewerId);
    if (!fallback?.proposal) fallback = { project, proposal: detail };
    if (hasPlanningEstimate(detail)) return { project, proposal: detail };
  }

  return fallback;
}

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = firstParam(params.q).trim();
  const kind = firstParam(params.kind);
  const category = firstParam(params.category);
  const needs = firstParam(params.needs) === '1' ? '1' : '';
  const needKind = firstParam(params.needKind);
  const skill = firstParam(params.skill);
  const needsActive = Boolean(needs || needKind || skill);
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const [matches, jams] = await Promise.all([app.searchProjects(viewerId, q), listPublicJams(app)]);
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
  const candidates = results.filter(isPublicProject);
  let needsError = false;
  let needsByProject: Awaited<ReturnType<typeof loadNeedSummaries>> = {};
  try { needsByProject = await loadNeedSummaries(app, candidates.map((project) => project.id), { needKind, skill }); }
  catch (error) { if (isFrameworkControlError(error)) throw error; needsError = true; }
  const publicProjects = needsActive ? (needsError ? [] : candidates.filter((project) => (needsByProject[project.id]?.openNeedCount ?? 0) > 0)) : candidates;
  const otherProjects = needsActive ? [] : results.filter((project) => !isPublicProject(project));
  // Public cards come from one batched read; only non-public results need per-viewer reads.
  const [featured, cards, otherProgress] = await Promise.all([
    loadFeaturedProject(app, publicProjects, viewerId),
    loadPublicDiscoveryCards(app, publicProjects),
    loadDiscoveryProgress(app, otherProjects, viewerId),
  ]);
  const covers = cards.covers;
  const progressByProject = { ...cards.progress, ...otherProgress };
  const now = Date.now();
  const openJams = jams.filter((jam) => jam.endsAt > now).slice(0, 3);
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;

  return (
    <SiteFrame viewer={viewer}>
      <DiscoveryCampaigns
        publicProjects={publicProjects}
        otherProjects={otherProjects}
        featured={featured}
        covers={covers}
        progressByProject={progressByProject}
        kinds={kinds}
        categories={categories}
        filters={{ q, kind, category, needs, needKind, skill }}
        needsByProject={needsByProject}
        needsError={needsError}
        jams={openJams}
        viewer={Boolean(user)}
      />
    </SiteFrame>
  );
}
