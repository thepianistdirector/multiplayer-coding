import { describe, expect, it } from 'vitest';
import { DomainError, treasuryBalance } from '@multiplayer/domain';
import { createSeededTestApp } from './helpers/test-app.js';

describe('treasury ledger', () => {
  it('derives balance from consecutive credits and never mutates prior entries', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    const first = await app.creditTreasury('usr_bob', neon.id, 100, 'seed-credit');
    expect(first.balanceMicro).toBe(100);
    const snapshot = await app.listTreasuryLedger('neon-colony', 'usr_bob');
    const second = await app.creditTreasury('usr_bob', neon.id, 250, 'seed-credit');
    expect(second.balanceMicro).toBe(350);
    const after = await app.listTreasuryLedger('neon-colony', 'usr_bob');
    expect(after.entries[0]).toEqual(snapshot.entries[0]);
    expect(after.entries.length).toBe(2);
    expect(treasuryBalance(after.entries)).toBe(350);
    expect(after.entries.length).toBe(snapshot.entries.length + 1);
    expect((await app.getProjectTreasury('neon-colony', 'usr_bob')).balanceMicro).toBe(350);
  });

  it('refuses an outsider without treasury.manage', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await expect(app.creditTreasury('usr_alice', neon.id, 10, 'seed-credit')).rejects.toThrow(DomainError);
    try {
      await app.creditTreasury('usr_alice', neon.id, 10, 'seed-credit');
      throw new Error('expected deny');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('FORBIDDEN');
    }
    expect((await app.listTreasuryLedger('neon-colony', 'usr_bob')).entries).toHaveLength(0);
  });
});
