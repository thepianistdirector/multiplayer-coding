import { capabilitiesForProjectRole, CLAIM_LASTS_MS, type ProjectRole } from '@multiplayer/domain';
import type { AppContract, ProjectRepositoryConnection, TaskSummary } from '@multiplayer/server';
import type { ClaimCredit, PublicQuestClaimState } from '../components/tanduna/PublicQuestClaim';
import { formatDate, formatMoment } from '../components/tanduna/labels';
import { authReturnEntry } from './auth-return';
import { publicProfilePath } from './profile-form';
import { prerequisiteHold, type TaskPrerequisite } from './task-prerequisites';

type ClaimReadApp = Pick<AppContract, 'getSourceControlIdentity' | 'loadProjectWorkspace'>;
/** One read (the scoped task view): status, holder ID, name, time and note always agree. */
type ClaimTask = Pick<TaskSummary, 'status' | 'claim' | 'supersession'>;

/** A new connection must not take over links saved against the previous repository. */
export function questRepositoryLinks(
  connection: Pick<ProjectRepositoryConnection, 'id' | 'projectId' | 'fullName' | 'htmlUrl'> | null,
  projectId: string,
  repositoryId: string | null,
  pullNumber: number | null,
) {
  if (!connection || connection.projectId !== projectId || connection.id !== repositoryId) {
    return { repository: null, mergedHref: null };
  }
  return {
    repository: { fullName: connection.fullName, htmlUrl: connection.htmlUrl },
    mergedHref: pullNumber === null ? null : `${connection.htmlUrl}/pull/${pullNumber}`,
  };
}

/** Read only the viewer's own link and keep the provider identity on the server. */
async function claimCredit(app: ClaimReadApp, viewerId: string, repositoryMatched: boolean): Promise<ClaimCredit> {
  if (!repositoryMatched) return 'unverified';
  try {
    return (await app.getSourceControlIdentity(viewerId)) ? 'linked' : 'missing';
  } catch {
    return 'unknown';
  }
}

function claimWindow(claimedAt: number, mine: boolean, repositoryMatched: boolean): string {
  const deadline = claimedAt + CLAIM_LASTS_MS;
  const passed = Date.now() >= deadline;
  if (!repositoryMatched) {
    return passed ? 'The 48-hour claim window has passed.' : `The 48-hour claim window ends ${formatMoment(deadline)}.`;
  }
  const account = mine ? 'your linked GitHub account' : 'the holder’s linked GitHub account';
  return passed
    ? `48 hours have passed. Only an open or merged pull request for this quest under ${account} keeps the claim.`
    : `Ends ${formatMoment(deadline)} unless a pull request is open or merged for this quest under ${account}.`;
}

/**
 * What the claim box says, from saved state only. The server still decides the claim itself;
 * this only picks the honest next step. Null hides the box (superseded, unpublished or closed).
 */
export async function publicClaimState({
  app,
  projectSlug,
  task,
  publicationState,
  prerequisites,
  repositoryMatched,
  viewerId,
  questPath,
  justClaimed,
}: {
  app: ClaimReadApp;
  projectSlug: string;
  task: ClaimTask;
  publicationState: string | null;
  prerequisites: readonly TaskPrerequisite[];
  repositoryMatched: boolean;
  viewerId: string | null;
  questPath: string;
  justClaimed: boolean;
}): Promise<PublicQuestClaimState | null> {
  if (task.supersession) return null;
  if (publicationState !== 'PUBLISHED' && publicationState !== 'LEGACY_UNREVIEWED') return null;
  const claim = task.claim ?? null;
  const open = task.status === 'BACKLOG' || task.status === 'READY';
  if (!claim && !open) return null;
  if (claim) {
    const mine = claim.userId === viewerId;
    const attribution = {
      // The view falls back to the raw user ID when it has no name; never print that.
      name: claim.displayName && claim.displayName !== claim.userId ? claim.displayName : 'A contributor',
      profile: claim.username ? publicProfilePath(claim.username) : null,
      mine,
      since: formatDate(claim.claimedAt),
      note: claim.note ?? null,
    };
    if (task.status === 'DONE' || task.status === 'CANCELLED') return { kind: 'history', ...attribution };
    return {
      kind: 'claimed',
      ...attribution,
      // Only a plain claim runs out; work underway or in review keeps it.
      ends: task.status === 'CLAIMED' ? claimWindow(claim.claimedAt, mine, repositoryMatched) : null,
      credit: mine && viewerId ? await claimCredit(app, viewerId, repositoryMatched) : null,
      justClaimed: mine && task.status === 'CLAIMED' && justClaimed,
      // Release needs a plain claim: work underway or in review is not handed back from here.
      canRelease: mine && task.status === 'CLAIMED',
    };
  }
  // Offer the claim only when every prerequisite is confirmed closed; an unread one is not assumed done.
  const hold = prerequisiteHold(prerequisites);
  if (hold) return { kind: hold === 'waiting' ? 'waiting' : 'unavailable' };
  if (!viewerId) return { kind: 'sign-in', href: authReturnEntry('/auth/sign-in', questPath), repositoryMatched };
  // Without the member list the right button (join or not, role or not) is unknown.
  const members = await app.loadProjectWorkspace(projectSlug, viewerId).then((view) => view.members, () => null);
  if (!members) return { kind: 'unavailable' };
  const membership = members.find((member) => member.userId === viewerId);
  if (membership && !capabilitiesForProjectRole(membership.role as ProjectRole).has('channel.write')) return { kind: 'no-role' };
  const credit = await claimCredit(app, viewerId, repositoryMatched);
  return membership ? { kind: 'claim', credit } : { kind: 'join', credit };
}
