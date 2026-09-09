/**
 * Read scheduling for the public project page, after the overview gate.
 *
 * The route still awaits the authoritative overview first; nothing here runs before
 * that resolves. Given the overview result, the six independent scoped reads
 * (workspace, proposals, content, repository, media, progress) start together under the same
 * viewer and the same guard. The capacity preview starts as soon as the proposal
 * list answers, without waiting for the other reads. The public following read
 * starts with the independent reads because the project id, visibility and viewer
 * are already known; anonymous or non-public viewers get `false` with no call.
 *
 * Pure with respect to Next: the guard (loadOrNotFound in the route) is injected so
 * the scheduling can be exercised with deferred promises in a focused test.
 */
import { isDomainError } from '@multiplayer/domain';
import type { AppContract, ProposalSummary, ScopedProposalView } from '@multiplayer/server';
import { isOpenProposal, isPublicProject } from '../components/tanduna/labels';

export type ReadGuard = <T>(fn: () => Promise<T>) => Promise<T>;

export type ProjectPresentationApp = Pick<
  AppContract,
  | 'loadProjectWorkspace'
  | 'listProjectProposals'
  | 'getProjectCampaignContent'
  | 'getProjectRepositoryConnection'
  | 'listProjectMedia'
  | 'getScopedProposalView'
  | 'isFollowingProject'
  | 'getProjectProgress'
  | 'listPublicProjectNeeds'
  | 'listProjectNeeds'
>;

export type ProjectPresentationReadsInput = {
  app: ProjectPresentationApp;
  /** The route param, exactly as the route already passed it to each scoped read. */
  projectSlug: string;
  /** From the already-resolved overview: id and visibility for following, slug for the capacity scan. */
  project: { id: string; slug: string; visibility: string };
  viewerId: string | null;
  guard: ReadGuard;
};

export type ProjectPresentationReads = {
  channels: Awaited<ReturnType<AppContract['loadProjectWorkspace']>>['channels'];
  members: Awaited<ReturnType<AppContract['loadProjectWorkspace']>>['members'];
  proposals: ProposalSummary[];
  storySections: Awaited<ReturnType<AppContract['getProjectCampaignContent']>>['storySections'];
  links: Awaited<ReturnType<AppContract['getProjectCampaignContent']>>['links'];
  repository: Awaited<ReturnType<AppContract['getProjectRepositoryConnection']>>;
  images: Awaited<ReturnType<AppContract['listProjectMedia']>>;
  capacityProposal: ScopedProposalView | null;
  following: boolean;
  needs: Awaited<ReturnType<AppContract['listProjectNeeds']>> | null;
  projectProgress: Awaited<ReturnType<AppContract['getProjectProgress']>>;
};

export function hasPlanningEstimate(view: ScopedProposalView): boolean {
  return view.options.some(
    (option) => option.estimatedTokens !== null || option.estimatedDeveloperMinutes !== null,
  );
}

/**
 * Scans at most six open proposals, newest first (reverse of the list order), one at
 * a time. Returns the first with a planning estimate, else the first detail read.
 * Sequential on purpose: a hit stops the scan and no further detail is read.
 */
export async function loadCapacityProposal(
  app: Pick<ProjectPresentationApp, 'getScopedProposalView'>,
  projectSlug: string,
  proposals: ProposalSummary[],
  viewerId: string | null,
  guard: ReadGuard,
): Promise<ScopedProposalView | null> {
  let fallback: ScopedProposalView | null = null;
  const openProposals = [...proposals].reverse().filter((proposal) => isOpenProposal(proposal.status));
  for (const proposal of openProposals.slice(0, 6)) {
    const detail = await guard(() => app.getScopedProposalView(projectSlug, proposal.id, viewerId));
    fallback ??= detail;
    if (hasPlanningEstimate(detail)) return detail;
  }
  return fallback;
}

/** A guard that throws synchronously must not orphan reads already started. */
function start<T>(guard: ReadGuard, fn: () => Promise<T>): Promise<T> {
  try {
    return guard(fn);
  } catch (error) {
    return Promise.reject(error);
  }
}

export async function loadProjectPresentationReads({
  app,
  projectSlug,
  project,
  viewerId,
  guard,
}: ProjectPresentationReadsInput): Promise<ProjectPresentationReads> {
  const workspace = start(guard, () => app.loadProjectWorkspace(projectSlug, viewerId));
  const proposalList = start(guard, () => app.listProjectProposals(projectSlug, viewerId));
  const content = start(guard, () => app.getProjectCampaignContent(projectSlug, viewerId));
  const repository = start(guard, () => app.getProjectRepositoryConnection(projectSlug, viewerId));
  const images = start(guard, () => app.listProjectMedia(projectSlug, viewerId));
  const projectProgress = start(guard, () => app.getProjectProgress(projectSlug, viewerId));
  // Every public project gets the public presentation and its theoretical proposal
  // preview, whatever its kind or license; that presentation is not a crowdfunding
  // claim. Unlisted and private projects a member can open keep the plain layout.
  const isPublic = isPublicProject(project);
  const needs = start(guard, async () => {
    if (isPublic) return app.listPublicProjectNeeds({ projectIds: [project.id], limit: 5 });
    try { return await app.listProjectNeeds(projectSlug, viewerId, { limit: 5 }); }
    catch (error) {
      // A live invite or organization membership can permit the project row without its content.
      // Omit this optional content section; do not weaken the scoped needs reader or claim zero.
      if (isDomainError(error) && error.code === 'NOT_FOUND') return null;
      throw error;
    }
  });
  const capacityProposal: Promise<ScopedProposalView | null> = isPublic
    ? proposalList.then(({ proposals }) => loadCapacityProposal(app, project.slug, proposals, viewerId, guard))
    : Promise.resolve(null);
  const following: Promise<boolean> =
    isPublic && viewerId ? app.isFollowingProject(viewerId, project.id) : Promise.resolve(false);
  const [
    { channels, members },
    { proposals },
    { storySections, links },
    repositoryValue,
    imagesValue,
    capacityValue,
    followingValue,
    progressValue,
    needsValue,
  ] = await Promise.all([workspace, proposalList, content, repository, images, capacityProposal, following, projectProgress, needs]);
  return {
    channels,
    members,
    proposals,
    storySections,
    links,
    repository: repositoryValue,
    images: imagesValue,
    capacityProposal: capacityValue,
    following: followingValue,
    projectProgress: progressValue,
    needs: needsValue,
  };
}
