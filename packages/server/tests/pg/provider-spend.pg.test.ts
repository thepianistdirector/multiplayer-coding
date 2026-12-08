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

  it('admits exactly one of two concurrent reservations when the month has room for one', async () => {
    const budget = createPgPublicationReviewBudget(h.app.servicePool, 1_000_000);
    const now = Date.UTC(2026, 11, 8, 14);
    const results = await Promise.all([budget.reserve(now, 600_000), budget.reserve(now, 600_000)]);
    expect(results.filter((id) => id !== null)).toHaveLength(1);
  });

  it('counts this UTC month only, settles a reservation down to its cost, and keeps unsettled ones at their worst case', async () => {
    const budget = createPgPublicationReviewBudget(h.app.servicePool, 2_000_000);
    const november = createPgPublicationReviewBudget(h.app.servicePool, 50_000_000);
    expect(await november.reserve(Date.UTC(2026, 10, 30, 23), 40_000_000)).not.toBeNull();
    const now = Date.UTC(2026, 11, 8, 14);
    const settled = await budget.reserve(now, 900_000);
    const unsettled = await budget.reserve(now, 900_000);
    expect(settled && unsettled).toBeTruthy();
    expect(await budget.reserve(now, 900_000)).toBeNull();
    await budget.settle(settled!, 100_000, 'msg_1');
    expect(await budget.reserve(now, 900_000)).not.toBeNull();
    const rows = await h.owner.query('SELECT micro_usd::int, reference FROM provider_spend WHERE id = $1', [settled]);
    expect(rows.rows).toEqual([{ micro_usd: 100_000, reference: 'msg_1' }]);
  });

  it('is invisible and unwritable to the application role', async () => {
    const budget = createPgPublicationReviewBudget(h.app.servicePool, 50_000_000);
    expect(await budget.reserve(1, 1)).not.toBeNull();
    const flags = await h.owner.query(
      "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'provider_spend'",
    );
    expect(flags.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    // h.app.pool connects as app_user, the role every request runs under.
    await expect(h.app.pool.query('SELECT id FROM provider_spend')).rejects.toThrow(/permission denied/);
    await expect(
      h.app.pool.query("INSERT INTO provider_spend (id, source, occurred_at, micro_usd) VALUES ('x', 'anthropic_publication_review', 1, 0)"),
    ).rejects.toThrow(/permission denied/);
    await expect(h.app.pool.query('UPDATE provider_spend SET micro_usd = 0')).rejects.toThrow(/permission denied/);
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
