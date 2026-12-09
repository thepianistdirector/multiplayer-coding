import { capabilitiesForProjectRole, type ProjectRole } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import type { PublicQuestClaimState } from '../components/tanduna/PublicQuestClaim';
import type { SavedTask } from '../components/tanduna/PublicTaskBrief';
import { authReturnEntry } from './auth-return';
import type { TaskPrerequisite } from './task-prerequisites';

type ClaimReadApp = Pick<AppContract, 'getSourceControlIdentity' | 'loadProjectWorkspace'>;
type ClaimTask = Pick<SavedTask, 'status' | 'claim' | 'supersession'>;

/**
 * What the claim box says, from saved state only. The server still decides the claim itself;
 * this only picks the honest next step. Null hides the box (superseded, unpublished or closed).
 */
export async function publicClaimState({
  app,
  projectSlug,
  task,
  claimantName,
  publicationState,
  prerequisites,
  viewerId,
  questPath,
  justClaimed,
}: {
  app: ClaimReadApp;
  projectSlug: string;
  task: ClaimTask;
  claimantName: string | null;
  publicationState: string | null;
  prerequisites: readonly TaskPrerequisite[];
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
    const working = !['DONE', 'CANCELLED'].includes(task.status);
    return {
      kind: 'claimed',
      // The view falls back to the raw user ID when it has no name; never print that.
      name: claimantName && claimantName !== claim.userId ? claimantName : 'A contributor',
      mine,
      since: new Date(claim.claimedAt).toISOString().slice(0, 10),
      note: claim.note ?? null,
      needsGitHub: mine && working && viewerId !== null && (await app.getSourceControlIdentity(viewerId)) === null,
      justClaimed: mine && justClaimed,
    };
  }
  // A prerequisite that could not be read is left to the server, which checks them all.
  if (prerequisites.some((item) => item.status !== null && item.status !== 'DONE' && item.status !== 'CANCELLED')) {
    return { kind: 'waiting' };
  }
  if (!viewerId) return { kind: 'sign-in', href: authReturnEntry('/auth/sign-in', questPath) };
  // An unreadable member list offers the plain claim; the server checks membership itself.
  const members = await app.loadProjectWorkspace(projectSlug, viewerId).then((view) => view.members, () => null);
  if (!members) return { kind: 'claim' };
  const membership = members.find((member) => member.userId === viewerId);
  if (!membership) return { kind: 'join' };
  return capabilitiesForProjectRole(membership.role as ProjectRole).has('channel.write') ? { kind: 'claim' } : { kind: 'no-role' };
}
