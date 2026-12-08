import { appDatabaseUrl, createPool } from '@multiplayer/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureTestDatabase, requiredDatabaseUrl } from '../helpers/test-app.js';
import { PG_ENABLED, openPgHarness, type PgHarness } from './harness.js';

// The Workers profile builds one pool per request. A page that fans out into dozens of queries must reuse
// that request's connections: opening one per query through two slots queued page loads past the
// connection timeout in production (Error: timeout exceeded when trying to connect).
describe.skipIf(!PG_ENABLED)('edge pool profile', () => {
  let h: PgHarness;
  const previous = process.env.DATABASE_POOL_PROFILE;
  beforeAll(async () => {
    h = await openPgHarness();
    process.env.DATABASE_POOL_PROFILE = 'edge';
  });
  afterAll(async () => {
    if (previous === undefined) delete process.env.DATABASE_POOL_PROFILE;
    else process.env.DATABASE_POOL_PROFILE = previous;
    await h.close();
  });

  it('serves many queries over at most two reused connections within one pool', async () => {
    const pool = createPool(appDatabaseUrl(await ensureTestDatabase(requiredDatabaseUrl())));
    try {
      const pids = await Promise.all(
        Array.from({ length: 40 }, () =>
          pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid').then((result) => result.rows[0]!.pid),
        ),
      );
      expect(new Set(pids).size).toBeLessThanOrEqual(2);
    } finally {
      await pool.end();
    }
  });
});
