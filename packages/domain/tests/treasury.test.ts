import { describe, expect, it } from 'vitest';
import { treasuryBalance, type LedgerEntry } from '../src/treasury.js';

describe('treasuryBalance', () => {
  it('equals the sum of consecutive credits and never mutates entries', () => {
    const entries: LedgerEntry[] = [
      { id: '1', accountId: 'a', amountMicro: 100, reason: 'credit', createdAt: 1, actorUserId: 'u' },
      { id: '2', accountId: 'a', amountMicro: 250, reason: 'credit', createdAt: 2, actorUserId: 'u' },
    ];
    const snapshot = structuredClone(entries);
    expect(treasuryBalance(entries)).toBe(350);
    expect(entries).toEqual(snapshot);
  });

  it('refuses a ledger that would go negative', () => {
    const entries: LedgerEntry[] = [
      { id: '1', accountId: 'a', amountMicro: 10, reason: 'credit', createdAt: 1, actorUserId: 'u' },
      { id: '2', accountId: 'a', amountMicro: -11, reason: 'adjust', createdAt: 2, actorUserId: 'u' },
    ];
    const snapshot = structuredClone(entries);
    expect(() => treasuryBalance(entries)).toThrow(/negative/);
    expect(entries).toEqual(snapshot);
  });
});
