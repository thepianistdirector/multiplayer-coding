/**
 * Read scheduling for the public project page, after the overview gate.
 *
 * The route still awaits the authoritative overview first; nothing here runs before
 * that resolves. Given the overview result, the six independent scoped reads
 * (workspace, proposals, content, repository, media, progress) start together under the same
 * viewer and the same guard. The capacity preview starts as soon as the proposal
 * list answers, without waiting for the other reads.
 *
 * Pure with respect to Next: the guard (loadOrNotFound in the route) is injected so
 * the scheduling can be exercised with deferred promises in a focused test.
 */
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
  | 'getProjectProgress'
>;

export type ProjectPresentationReadsInput = {
  app: ProjectPresentationApp;
  /** The route param, exactly as the route already passed it to each scoped read. */
  projectSlug: string;
  /** From the already-resolved overview: visibility and slug for the capacity scan. */
  project: { slug: string; visibility: string };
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
  // preview, whatever its kind or license.
  // Unlisted and private projects a member can open keep the plain layout.
  const isPublic = isPublicProject(project);
  const capacityProposal: Promise<ScopedProposalView | null> = isPublic
    ? proposalList.then(({ proposals }) => loadCapacityProposal(app, project.slug, proposals, viewerId, guard))
    : Promise.resolve(null);
  const [
    { channels, members },
    { proposals },
    { storySections, links },
    repositoryValue,
    imagesValue,
    capacityValue,
    progressValue,
  ] = await Promise.all([workspace, proposalList, content, repository, images, capacityProposal, projectProgress]);
  return {
    channels,
    members,
    proposals,
    storySections,
    links,
    repository: repositoryValue,
    images: imagesValue,
    capacityProposal: capacityValue,
    projectProgress: progressValue,
  };
}
