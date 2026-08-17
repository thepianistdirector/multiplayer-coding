import { describe, expect, it } from 'vitest';
import { DomainError, treasuryBalance } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { seedApp } from '../src/seed.js';

describe('treasury ledger', () => {
  it('derives balance from consecutive credits and never mutates prior entries', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;
    const first = app.creditTreasury('usr_bob', neon.id, 100, 'seed-credit');
    expect(first.balanceMicro).toBe(100);
    const snapshot = structuredClone(app.db.ledger);
    const second = app.creditTreasury('usr_bob', neon.id, 250, 'seed-credit');
    expect(second.balanceMicro).toBe(350);
    expect(app.db.ledger[0]).toEqual(snapshot[0]);
    expect(app.db.ledger.length).toBe(2);
    const entries = app.db.ledger.filter((item) => item.accountId === first.id);
    expect(treasuryBalance(entries)).toBe(350);
    expect(app.db.ledger.length).toBe(snapshot.length + 1);
  });

  it('refuses an outsider without treasury.manage', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;
    expect(() => app.creditTreasury('usr_alice', neon.id, 10, 'seed-credit')).toThrow(DomainError);
    try {
      app.creditTreasury('usr_alice', neon.id, 10, 'seed-credit');
      throw new Error('expected deny');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('FORBIDDEN');
    }
    expect(app.db.ledger).toHaveLength(0);
  });
});
