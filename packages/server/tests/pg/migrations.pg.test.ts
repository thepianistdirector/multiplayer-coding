import { migrate } from '@multiplayer/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openPgHarness, PG_ENABLED, type PgHarness } from './harness.js';

let h: PgHarness;

describe.skipIf(!PG_ENABLED)('migrations', () => {
  beforeAll(async () => {
    h = await openPgHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('records every migration once, also after a rerun', async () => {
    await migrate(h.owner);
    expect(
      (await h.owner.query('SELECT count(*)::int AS count FROM _migrations')).rows[0].count,
    ).toBe(84);
  });
});
