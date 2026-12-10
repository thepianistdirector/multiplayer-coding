import { appDatabaseUrl, createPool, migrate } from '@multiplayer/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withActor } from '../../src/pg/client.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import { openPgHarness, PG_ENABLED, type PgHarness } from './harness.js';

let h: PgHarness;
let pool: ReturnType<typeof createPool>;

describe.skipIf(!PG_ENABLED)('migrations', () => {
  beforeAll(async () => {
    h = await openPgHarness();
    pool = createPool(appDatabaseUrl(requiredDatabaseUrl()), { max: 1 });
  });
  afterAll(async () => {
    await pool?.end();
    await h?.close();
  });

  it('records every migration once, also after a rerun', async () => {
    await migrate(h.owner);
    expect(
      (await h.owner.query('SELECT count(*)::int AS count FROM _migrations')).rows[0].count,
    ).toBe(76);
  });

  // Project needs were removed from the product (#203). The table stays until a migration drops it.
  it('keeps the unused project_needs table closed to private reads and raw writes', async () => {
    expect(
      (
        await h.owner.query(
          "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.project_needs'::regclass",
        )
      ).rows[0],
    ).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    for (const command of [
      'SELECT creator_actor_id FROM project_needs',
      'SELECT request_key FROM project_needs',
      'SELECT creation_content FROM project_needs',
      "INSERT INTO project_needs(id) VALUES('illegal')",
      "UPDATE project_needs SET status='CLOSED'",
      'DELETE FROM project_needs',
    ])
      await expect(withActor(pool, 'owner', (tx) => tx.query(command))).rejects.toMatchObject({
        code: '42501',
      });
  });
});
