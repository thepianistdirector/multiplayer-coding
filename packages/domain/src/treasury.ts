import { DomainError } from './errors.js';

export const BUILD_CREDIT = 'BUILD_CREDIT';

export interface LedgerEntry {
  id: string;
  accountId: string;
  amountMicro: number;
  reason: string;
  createdAt: number;
  actorUserId: string | null;
}

export function applyLedgerEntry(balanceMicro: number, amountMicro: number): number {
  const next = balanceMicro + amountMicro;
  if (next < 0) {
    throw new DomainError('INVALID_STATE', 'Treasury cannot go negative');
  }
  return next;
}

export function sumLedger(entries: readonly LedgerEntry[]): number {
  return entries.reduce((sum, entry) => applyLedgerEntry(sum, entry.amountMicro), 0);
}

export function treasuryBalance(entries: readonly LedgerEntry[]): number {
  return sumLedger(entries);
}

export function assertNoWithdrawal(kind: string): void {
  if (kind === 'withdraw' || kind === 'cash_out' || kind === 'payout') {
    throw new DomainError('FORBIDDEN', 'Treasury balances are not withdrawable');
  }
}
