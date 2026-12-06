import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient, QueryResult } from 'pg';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

// Hold actual empty reads until both transactions have observed the missing nonce.
// The inserts, unique index, transactions and RLS all run in PostgreSQL.
async function raceAfterEmptyReads<T>(
  pool: Pool,
  nonce: string,
  run: () => Promise<T>,
): Promise<T> {
  const clients = new Set<PoolClient>();
  let arrivals = 0;
  let timedOut = false;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const timer = setTimeout(() => {
    timedOut = true;
    release();
  }, 5000);
  const connect = pool.connect.bind(pool);
  const spy = vi.spyOn(pool, 'connect').mockImplementation((async () => {
    const client = await connect();
    return new Proxy(client, {
      get(target, key) {
        if (key === 'query') {
          return async (sql: string, values?: unknown[]): Promise<QueryResult> => {
            const result = await client.query(sql, values);
            if (
              sql === 'SELECT * FROM messages WHERE channel_id = $1 AND nonce = $2' &&
              values?.[1] === nonce &&
              result.rowCount === 0
            ) {
              clients.add(client);
              arrivals += 1;
              if (arrivals === 2) release();
              await gate;
            }
            return result;
          };
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }) as Pool['connect']);
  try {
    const result = await run();
    expect(timedOut).toBe(false);
    expect(arrivals).toBe(2);
    expect(clients.size).toBe(2);
    return result;
  } finally {
    clearTimeout(timer);
    release();
    spy.mockRestore();
  }
}

describe.skipIf(!PG_ENABLED)('concurrent message retries pg', () => {
  let harness: PgHarness;
  let channelId: string;

  beforeAll(async () => {
    harness = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_owner',
      email: 'owner@local.test',
      username: 'owner',
    });
    const project = await harness.app.createSeedProject('usr_owner', projectInput('retry-chat'));
    const channels = await harness.owner.query<{ id: string }>(
      "SELECT id FROM channels WHERE project_id = $1 AND name = 'general'",
      [project.id],
    );
    channelId = channels.rows[0]!.id;
  });
  afterAll(async () => {
    await harness?.close();
  });

  it.each([
    ['same body', 'same body'],
    ['first submitted body', 'other submitted body'],
  ])('returns one saved message for concurrent retries (%s / %s)', async (firstBody, otherBody) => {
    const publish = vi.spyOn(harness.app.adapters.realtime, 'publish');
    try {
      const results = await raceAfterEmptyReads(harness.app.pool, 'nce_race', () =>
        Promise.allSettled([
          harness.app.postMessage('usr_owner', channelId, firstBody, 'nce_race'),
          harness.app.postMessage('usr_owner', channelId, otherBody, 'nce_race'),
        ]),
      );
      expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
      const rows = await harness.owner.query<{ id: string; body: string }>(
        'SELECT id, body FROM messages WHERE channel_id = $1 AND nonce = $2',
        [channelId, 'nce_race'],
      );
      expect(rows.rows).toHaveLength(1);
      const saved = rows.rows[0]!;
      expect([firstBody, otherBody]).toContain(saved.body);
      for (const result of results) {
        if (result.status === 'fulfilled') expect(result.value).toMatchObject(saved);
      }
      const replay = await harness.app.postMessage(
        'usr_owner',
        channelId,
        'newer draft',
        'nce_race',
      );
      expect(replay).toMatchObject(saved);
      expect(publish.mock.calls.filter((call) => call[1] === 'message.created')).toHaveLength(1);
    } finally {
      publish.mockRestore();
    }
  });

  it('keeps distinct nonces and channel scopes independent', async () => {
    const project = await harness.app.createSeedProject('usr_owner', projectInput('retry-other'));
    const channels = await harness.owner.query<{ id: string }>(
      "SELECT id FROM channels WHERE project_id = $1 AND name = 'general'",
      [project.id],
    );
    const messages = await Promise.all([
      harness.app.postMessage('usr_owner', channelId, 'A', 'nce_a'),
      harness.app.postMessage('usr_owner', channelId, 'B', 'nce_b'),
      harness.app.postMessage('usr_owner', channels.rows[0]!.id, 'C', 'nce_a'),
    ]);
    expect(new Set(messages.map((message) => message.id)).size).toBe(3);
    expect(messages.map((message) => message.body)).toEqual(['A', 'B', 'C']);
  });
});
