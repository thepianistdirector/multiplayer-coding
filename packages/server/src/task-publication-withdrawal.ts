import { DomainError } from '@multiplayer/domain';
import type { TaskPublication, WithdrawTaskPublicationInput } from './task-publication-types.js';

export function parseWithdrawTaskPublicationInput(value: unknown): WithdrawTaskPublicationInput {
  const input = (value ?? {}) as Partial<WithdrawTaskPublicationInput>;
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (typeof input.publicationId !== 'string' || !input.publicationId || input.publicationId.length > 160)
    throw new DomainError('INVALID_INPUT', 'Provide the task publication id');
  if (!reason || reason.length > 500 || reason.includes('\0'))
    throw new DomainError('INVALID_INPUT', 'Give a reason of 1 to 500 characters');
  return { publicationId: input.publicationId, reason };
}

/** A submission whose review requested changes or failed, or a plan its poll rejected, can be closed as history. */
export function canWithdrawTaskPublication(publication: Pick<TaskPublication, 'status' | 'review'>): boolean {
  return (
    (publication.status === 'SUBMITTED' &&
      (publication.review.status === 'CHANGES_REQUESTED' || publication.review.status === 'FAILED')) ||
    publication.status === 'REJECTED'
  );
}

export function requireWithdrawalReplay(publication: TaskPublication, reason: string): TaskPublication {
  if (publication.withdrawn?.reason !== reason)
    throw new DomainError('CONFLICT', 'This submission was already withdrawn with another reason');
  return structuredClone(publication);
}
