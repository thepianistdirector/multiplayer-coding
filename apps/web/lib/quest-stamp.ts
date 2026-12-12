import type { AppContract, GauntletPullView, QuestGauntletView } from '@multiplayer/server';
import type { PrerequisiteHold } from './task-prerequisites';
import { taskWorkStatus, type TaskWorkPublication } from './task-work-status';

/** Where a quest stands, as the one word stamped on its ticket. */
export type QuestStamp = {
  tone: 'open' | 'claimed' | 'passed' | 'bounced' | 'merged' | 'done' | 'closed' | 'draft';
  label: string;
};

export type StampPull = Pick<GauntletPullView, 'pullState' | 'status' | 'draft' | 'number'>;

type StampTask = Pick<Awaited<ReturnType<AppContract['getScopedTask']>>['task'], 'status' | 'claim' | 'completion' | 'supersession'>;

/** The words for a quest still held back by the review of its plan. */
const IN_PLAN_REVIEW: Record<string, string> = {
  REVIEW_RUNNING: 'Review running',
  CHANGES_REQUESTED: 'Changes requested',
  REVIEW_FAILED: 'Review failed',
  AWAITING_APPROVAL: 'Awaiting approval',
};

/**
 * A finished state wins over everything; then publication; then the verdict on an open pull
 * request, passed before bounced so one good attempt is not hidden by a bad one; then the work
 * status; then the claim. A free quest held by a prerequisite is not stamped Open.
 */
export function questStamp(task: StampTask, publication: TaskWorkPublication | null, pulls: readonly StampPull[], hold: PrerequisiteHold = null, activity?: QuestGauntletView['activity']): QuestStamp {
  if (task.supersession) return { tone: 'closed', label: task.supersession.kind === 'closed' ? 'Closed' : 'Replaced' };
  if (task.status === 'DONE') {
    // A maintainer can enter a PR number without a corresponding GitHub event.
    const reference = task.completion?.pullNumber;
    const merged = reference === undefined
      ? (activity ? activity.merged > 0 : pulls.some((pull) => pull.pullState === 'merged'))
      : activity?.mergedReference === reference;
    return merged ? { tone: 'merged', label: 'Merged' } : { tone: 'done', label: 'Done' };
  }
  if (task.status === 'CANCELLED') return { tone: 'closed', label: 'Closed' };
  if (publication?.state === 'DRAFT') return { tone: 'draft', label: 'Draft' };
  if (publication?.state === 'SUBMITTED') return { tone: 'draft', label: IN_PLAN_REVIEW[taskWorkStatus(task.status, publication)] ?? 'Awaiting review' };
  const open = pulls.filter((pull) => pull.pullState === 'open');
  if (activity ? activity.reviewable > 0 : open.some((pull) => !pull.draft && pull.status === 'PASSED')) return { tone: 'passed', label: 'Passed' };
  if (activity ? activity.open > 0 && activity.drafts === activity.open : open.length && open.every((pull) => pull.draft)) return { tone: 'claimed', label: 'Draft PR' };
  if (activity ? activity.openBounced > 0 : open.some((pull) => pull.status === 'BOUNCED')) return { tone: 'bounced', label: 'Bounced' };
  if (task.status === 'BLOCKED') return { tone: 'draft', label: 'Blocked' };
  if (task.status === 'IN_PROGRESS') return { tone: 'claimed', label: 'In progress' };
  if (task.status === 'IN_REVIEW') return { tone: 'claimed', label: 'In review' };
  if (!task.claim && (task.status === 'READY' || task.status === 'BACKLOG')) {
    return hold ? { tone: 'draft', label: hold === 'waiting' ? 'Waiting' : 'Unconfirmed' } : { tone: 'open', label: 'Open' };
  }
  return { tone: 'claimed', label: 'Claimed' };
}
