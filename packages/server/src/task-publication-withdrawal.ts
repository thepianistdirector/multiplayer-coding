import { DomainError } from '@multiplayer/domain';
import type { WithdrawTaskPublicationInput } from './task-publication-types.js';

export function parseWithdrawTaskPublicationInput(value: unknown): WithdrawTaskPublicationInput {
  const input = (value ?? {}) as Partial<WithdrawTaskPublicationInput>;
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (typeof input.publicationId !== 'string' || !input.publicationId || input.publicationId.length > 160)
    throw new DomainError('INVALID_INPUT', 'Provide the task publication id');
  if (!reason || reason.length > 500 || reason.includes('\0'))
    throw new DomainError('INVALID_INPUT', 'Give a reason of 1 to 500 characters');
  return { publicationId: input.publicationId, reason };
}
