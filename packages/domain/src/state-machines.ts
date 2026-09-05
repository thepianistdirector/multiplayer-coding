import { DomainError } from './errors.js';
import type {
  BuildSlotStatus,
  PledgeStatus,
  ProposalStatus,
  RunStatus,
  TaskStatus,
} from './types.js';

export function transition<S extends string>(
  machine: string,
  from: S,
  allowed: Partial<Record<S, readonly S[]>>,
  to: S,
): S {
  const next = allowed[from];
  if (!next || !next.includes(to)) {
    throw new DomainError('INVALID_STATE', `Illegal ${machine} transition ${from} -> ${to}`, {
      machine,
      from,
      to,
    });
  }
  return to;
}

const PROPOSAL: Partial<Record<ProposalStatus, readonly ProposalStatus[]>> = {
  DRAFT: ['DISCUSSION', 'CANCELLED'],
  DISCUSSION: ['VOTING', 'CANCELLED', 'SUPERSEDED'],
  VOTING: ['DECIDED_APPROVED', 'DECIDED_REJECTED', 'DEFERRED', 'CANCELLED'],
  DECIDED_APPROVED: ['IMPLEMENTING', 'SUPERSEDED'],
  DECIDED_REJECTED: ['SUPERSEDED'],
  DEFERRED: ['DISCUSSION', 'VOTING', 'CANCELLED'],
  IMPLEMENTING: ['DELIVERED', 'SUPERSEDED'],
  DELIVERED: [],
  SUPERSEDED: [],
  CANCELLED: [],
};

const TASK: Partial<Record<TaskStatus, readonly TaskStatus[]>> = {
  BACKLOG: ['READY', 'CLAIMED', 'CANCELLED'],
  READY: ['CLAIMED', 'BACKLOG', 'CANCELLED'],
  CLAIMED: ['IN_PROGRESS', 'READY', 'BACKLOG', 'CANCELLED'],
  IN_PROGRESS: ['BLOCKED', 'IN_REVIEW', 'DONE', 'CANCELLED'],
  BLOCKED: ['IN_PROGRESS', 'READY', 'CANCELLED'],
  IN_REVIEW: ['DONE', 'IN_PROGRESS', 'CANCELLED'],
  DONE: [],
  CANCELLED: [],
};

const SLOT: Partial<Record<BuildSlotStatus, readonly BuildSlotStatus[]>> = {
  QUEUED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['PAUSED', 'BLOCKED', 'IN_REVIEW', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['ACTIVE', 'CANCELLED'],
  BLOCKED: ['ACTIVE', 'CANCELLED'],
  IN_REVIEW: ['COMPLETED', 'ACTIVE', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const PLEDGE: Partial<Record<PledgeStatus, readonly PledgeStatus[]>> = {
  DRAFT: ['OFFERED', 'REVOKED'],
  OFFERED: ['ACCEPTED', 'REJECTED', 'REVOKED', 'EXPIRED', 'INVALIDATED'],
  ACCEPTED: ['LEASED', 'REVOKED', 'EXPIRED', 'INVALIDATED'],
  LEASED: ['RUNNING', 'EXPIRED', 'INVALIDATED', 'FAILED'],
  RUNNING: ['COMPLETED', 'FAILED', 'BLOCKED', 'REVOKED'],
  BLOCKED: ['RUNNING', 'FAILED', 'REVOKED'],
  REJECTED: [],
  REVOKED: [],
  EXPIRED: [],
  INVALIDATED: [],
  COMPLETED: [],
  FAILED: [],
};

const RUN: Partial<Record<RunStatus, readonly RunStatus[]>> = {
  QUEUED: ['LEASED', 'CANCELLED'],
  LEASED: ['STARTING', 'CANCELLED', 'TIMED_OUT'],
  STARTING: ['RUNNING', 'FAILED', 'CANCELLED', 'BLOCKED_POLICY', 'BLOCKED_INPUT'],
  RUNNING: [
    'PAUSED',
    'BLOCKED_PROVIDER_LIMIT',
    'BLOCKED_POLICY',
    'BLOCKED_INPUT',
    'COMPLETED',
    'FAILED',
    'CANCELLED',
    'TIMED_OUT',
    'LOST',
  ],
  PAUSED: ['RUNNING', 'CANCELLED', 'TIMED_OUT'],
  BLOCKED_PROVIDER_LIMIT: ['RUNNING', 'CANCELLED', 'FAILED'],
  BLOCKED_POLICY: ['CANCELLED', 'FAILED'],
  BLOCKED_INPUT: ['RUNNING', 'CANCELLED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
  TIMED_OUT: [],
  LOST: [],
};

export function transitionProposal(from: ProposalStatus, to: ProposalStatus): ProposalStatus {
  return transition('proposal', from, PROPOSAL, to);
}

export function transitionTask(from: TaskStatus, to: TaskStatus): TaskStatus {
  return transition('task', from, TASK, to);
}

export function transitionBuildSlot(from: BuildSlotStatus, to: BuildSlotStatus): BuildSlotStatus {
  return transition('build_slot', from, SLOT, to);
}

export function transitionPledge(from: PledgeStatus, to: PledgeStatus): PledgeStatus {
  return transition('pledge', from, PLEDGE, to);
}

export function transitionRun(from: RunStatus, to: RunStatus): RunStatus {
  return transition('run', from, RUN, to);
}

export function isTerminalRun(status: RunStatus): boolean {
  return (RUN[status] ?? []).length === 0 && status !== 'QUEUED';
}
