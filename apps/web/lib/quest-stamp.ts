import type { AppContract, GauntletPullView } from '@multiplayer/server';

/** Where a quest stands, as the one word stamped on its ticket. */
export type QuestStamp = {
  tone: 'open' | 'claimed' | 'passed' | 'bounced' | 'merged' | 'done' | 'closed' | 'draft';
  label: string;
};

export type StampPull = Pick<GauntletPullView, 'pullState' | 'status'>;

type StampTask = Pick<Awaited<ReturnType<AppContract['getScopedTask']>>['task'], 'status' | 'claim' | 'completion' | 'supersession'>;

/**
 * A finished state wins over everything; then publication; then the verdict on an open pull
 * request, passed before bounced so one good attempt is not hidden by a bad one; then the claim.
 */
export function questStamp(task: StampTask, publication: string | null, pulls: readonly StampPull[]): QuestStamp {
  if (task.supersession) return { tone: 'closed', label: task.supersession.kind === 'closed' ? 'Closed' : 'Replaced' };
  if (task.status === 'DONE') return task.completion ? { tone: 'merged', label: 'Merged' } : { tone: 'done', label: 'Done' };
  if (task.status === 'CANCELLED') return { tone: 'closed', label: 'Closed' };
  if (publication === 'DRAFT') return { tone: 'draft', label: 'Draft' };
  if (publication === 'SUBMITTED') return { tone: 'draft', label: 'Awaiting review' };
  const open = pulls.filter((pull) => pull.pullState === 'open');
  if (open.some((pull) => pull.status === 'PASSED')) return { tone: 'passed', label: 'Passed' };
  if (open.some((pull) => pull.status === 'BOUNCED')) return { tone: 'bounced', label: 'Bounced' };
  if (!task.claim && (task.status === 'READY' || task.status === 'BACKLOG')) return { tone: 'open', label: 'Open' };
  return { tone: 'claimed', label: 'Claimed' };
}
