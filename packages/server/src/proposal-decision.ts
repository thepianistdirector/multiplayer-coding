import { DomainError } from '@multiplayer/domain';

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
