import { DomainError, type ProposalStatus } from '@multiplayer/domain';

/** A decision is a maintainer choice, never a tally or advisory inference. */
export function approvedOptionForDecision(
  approved: boolean,
  optionKey: string | undefined,
  options: readonly { key: string }[],
): string | null {
  if (!approved) return null;
  if (optionKey !== undefined) {
    if (!options.some((option) => option.key === optionKey)) {
      throw new DomainError('INVALID_INPUT', 'Choose an existing poll alternative');
    }
    return optionKey;
  }
  // Preserve older binary API calls without inventing a recorded alternative.
  if (options.length === 2 && options.some((option) => option.key === 'yes') && options.some((option) => option.key === 'no')) return null;
  throw new DomainError('INVALID_INPUT', 'Choose the alternative to approve');
}

/**
 * Declining a DRAFT, DISCUSSION or DEFERRED poll withdraws it (CANCELLED) rather than recording a
 * vote outcome. A poll linked to a submitted task plan keeps its own rules.
 */
export function decidedStatus(
  current: ProposalStatus,
  approved: boolean,
  linkedToPlan: boolean,
): ProposalStatus {
  if (approved) return 'DECIDED_APPROVED';
  if (!linkedToPlan && (current === 'DRAFT' || current === 'DISCUSSION' || current === 'DEFERRED' || current === 'CANCELLED')) return 'CANCELLED';
  return 'DECIDED_REJECTED';
}
