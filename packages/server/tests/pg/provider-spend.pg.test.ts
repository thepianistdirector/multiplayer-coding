import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPgPublicationReviewBudget } from '../../src/pg/provider-spend.js';
import { openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

let h: PgHarness;

describe.skipIf(!PG_ENABLED)('provider spend (Postgres)', () => {
  beforeAll(async () => {
    h = await openPgHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await resetHarness(h);
  });

  it('subtracts this UTC month of recorded spend from the cap and ignores earlier months', async () => {
    const budget = createPgPublicationReviewBudget(h.app.servicePool, 50_000_000);
    const now = Date.UTC(2026, 11, 8, 14);
    await budget.record({ occurredAt: Date.UTC(2026, 10, 30, 23), microUsd: 40_000_000, reference: 'november' });
    await budget.record({ occurredAt: Date.UTC(2026, 11, 1), microUsd: 1_250_000, reference: 'msg_1' });
    await budget.record({ occurredAt: now, microUsd: 750_000, reference: null });
    expect(await budget.remainingMicroUsd(now)).toBe(48_000_000);
  });

  it('is invisible and unwritable to the application role', async () => {
    const budget = createPgPublicationReviewBudget(h.app.servicePool, 50_000_000);
    await budget.record({ occurredAt: 1, microUsd: 1, reference: null });
    const flags = await h.owner.query(
      "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'provider_spend'",
    );
    expect(flags.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    // h.app.pool connects as app_user, the role every request runs under.
    await expect(h.app.pool.query('SELECT id FROM provider_spend')).rejects.toThrow(/permission denied/);
    await expect(
      h.app.pool.query("INSERT INTO provider_spend (id, source, occurred_at, micro_usd) VALUES ('x', 'anthropic_publication_review', 1, 0)"),
    ).rejects.toThrow(/permission denied/);
  });

  it('refuses negative spend and unknown sources', async () => {
    await expect(
      h.app.servicePool.query("INSERT INTO provider_spend (id, source, occurred_at, micro_usd) VALUES ('a', 'anthropic_publication_review', 1, -1)"),
    ).rejects.toThrow(/check/);
    await expect(
      h.app.servicePool.query("INSERT INTO provider_spend (id, source, occurred_at, micro_usd) VALUES ('b', 'other', 1, 1)"),
    ).rejects.toThrow(/check/);
  });
});
