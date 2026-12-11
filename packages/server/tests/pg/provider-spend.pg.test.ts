import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

let h: PgHarness;

// The paid plan reviewer that wrote this table is gone. Its protections hold until the table is dropped.
describe.skipIf(!PG_ENABLED)('provider spend table (Postgres)', () => {
  beforeAll(async () => {
    h = await openPgHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await resetHarness(h);
  });

  it('is invisible and unwritable to the application role', async () => {
    await h.app.servicePool.query(
      "INSERT INTO provider_spend (id, source, occurred_at, micro_usd) VALUES ('r', 'anthropic_publication_review', 1, 1)",
    );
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
