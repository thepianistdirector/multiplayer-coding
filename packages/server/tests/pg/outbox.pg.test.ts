import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withService } from '../../src/pg/client.js';
import { drainOutbox, enqueueOutbox, type OutboxJob } from '../../src/pg/outbox.js';
import { openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

describe.skipIf(!PG_ENABLED)('outbox pg', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('reserves migration bookkeeping and queue mutation for trusted roles', async () => {
    for (const statement of [
      `INSERT INTO outbox (id, type, payload, created_at, attempts)
       VALUES ('obx_forged', 'test', '{}'::jsonb, 0, 0)`,
      `INSERT INTO webhook_deliveries (id, source, received_at)
       VALUES ('delivery_forged', 'github', 0)`,
      `DELETE FROM _migrations`,
    ]) {
      await expect(harness.app.pool.query(statement)).rejects.toMatchObject({ code: '42501' });
    }

    const acl = await harness.owner.query<{ role_name: string; privilege_type: string }>(
      `SELECT grantee AS role_name, privilege_type
         FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND table_name = '_migrations'
          AND grantee IN ('app_user', 'app_service')`,
    );
    expect(acl.rows).toEqual([]);

    const defaults = await harness.owner.query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM pg_default_acl d
         CROSS JOIN LATERAL aclexplode(COALESCE(d.defaclacl, acldefault('r', d.defaclrole))) a
         JOIN pg_roles r ON r.oid = a.grantee
        WHERE d.defaclobjtype = 'r'
          AND r.rolname IN ('app_user', 'app_service')
          AND a.privilege_type IN ('INSERT', 'UPDATE', 'DELETE')`,
    );
    expect(defaults.rows[0]?.n).toBe(0);
  });

  it('lets parallel drainers claim disjoint rows with FOR UPDATE SKIP LOCKED', async () => {
    const total = 10;
    await withService(harness.app.servicePool, 'outbox', async (tx) => {
      for (let i = 0; i < total; i += 1) {
        await enqueueOutbox(tx, { topic: 'test', payload: { i } });
      }
    });

    const firstClaimed: string[] = [];
    const secondClaimed: string[] = [];
    let arrivals = 0;
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const onBatchClaimed = async (index: 0 | 1, jobs: OutboxJob[]) => {
      const ids = jobs.map((job) => job.id);
      if (index === 0) firstClaimed.push(...ids);
      else secondClaimed.push(...ids);
      arrivals += 1;
      if (arrivals === 2) release();
      await released;
    };

    const seen: string[] = [];
    const counts: [number, number] = [0, 0];
    const makeHandler = (index: 0 | 1) => async (job: OutboxJob) => {
      seen.push(job.id);
      counts[index] += 1;
    };

    let timedOut = false;
    const watchdog = setTimeout(() => {
      timedOut = true;
      release();
    }, 4000);
    const [first, second] = await Promise.all([
      drainOutbox(harness.app.servicePool, makeHandler(0), {
        batchSize: 5,
        maxAttempts: 3,
        onBatchClaimed: (jobs) => onBatchClaimed(0, jobs),
      }),
      drainOutbox(harness.app.servicePool, makeHandler(1), {
        batchSize: 5,
        maxAttempts: 3,
        onBatchClaimed: (jobs) => onBatchClaimed(1, jobs),
      }),
    ]);
    clearTimeout(watchdog);
    if (timedOut || arrivals < 2) {
      throw new Error(
        'drainers did not claim concurrently — FOR UPDATE SKIP LOCKED is missing or not used',
      );
    }

    expect(firstClaimed.length).toBeGreaterThan(0);
    expect(secondClaimed.length).toBeGreaterThan(0);
    expect(new Set([...firstClaimed, ...secondClaimed]).size).toBe(
      firstClaimed.length + secondClaimed.length,
    );
    expect(first.claimed + second.claimed).toBe(total);
    expect(first.processed + second.processed).toBe(total);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    expect(counts[0] + counts[1]).toBe(total);
    expect(Math.min(counts[0] ?? 0, counts[1] ?? 0)).toBeGreaterThan(0);

    const pending = await harness.owner.query(
      `SELECT count(*)::int AS n FROM outbox
       WHERE processed_at IS NULL AND dead_lettered_at IS NULL`,
    );
    expect(pending.rows[0]?.n).toBe(0);
  });

  it('retries a failed job and dead-letters it after maxAttempts', async () => {
    const id = await withService(harness.app.servicePool, 'outbox', (tx) =>
      enqueueOutbox(tx, { topic: 'test', payload: { boom: true } }),
    );

    const boom = async () => {
      throw new Error('boom');
    };

    const first = await drainOutbox(harness.app.servicePool, boom, {
      batchSize: 1,
      maxAttempts: 3,
    });
    expect(first).toMatchObject({ claimed: 1, processed: 0, failed: 1, deadLettered: 0 });
    expect(await outboxRow(harness, id)).toMatchObject({
      attempts: 1,
      processed_at: null,
      dead_lettered_at: null,
      last_error: 'boom',
    });

    const second = await drainOutbox(harness.app.servicePool, boom, {
      batchSize: 1,
      maxAttempts: 3,
    });
    expect(second).toMatchObject({ claimed: 1, failed: 1, deadLettered: 0 });
    expect((await outboxRow(harness, id)).attempts).toBe(2);

    const third = await drainOutbox(harness.app.servicePool, boom, {
      batchSize: 1,
      maxAttempts: 3,
    });
    expect(third).toMatchObject({ claimed: 1, failed: 1, deadLettered: 1 });
    const dead = await outboxRow(harness, id);
    expect(dead.attempts).toBe(3);
    expect(dead.processed_at).toBeNull();
    expect(dead.dead_lettered_at).not.toBeNull();

    const fourth = await drainOutbox(harness.app.servicePool, boom, {
      batchSize: 1,
      maxAttempts: 3,
    });
    expect(fourth).toMatchObject({ claimed: 0, processed: 0, failed: 0, deadLettered: 0 });
  });

  it('rolls back a handler SQL error before recording the failed attempt', async () => {
    const id = await withService(harness.app.servicePool, 'outbox', (tx) =>
      enqueueOutbox(tx, { topic: 'test', payload: { sql: true } }),
    );

    const result = await drainOutbox(
      harness.app.servicePool,
      async (_job, tx) => {
        await tx.query('SELECT 1 / 0');
      },
      { batchSize: 1, maxAttempts: 1 },
    );

    expect(result).toMatchObject({ claimed: 1, processed: 0, failed: 1, deadLettered: 1 });
    expect(await outboxRow(harness, id)).toMatchObject({
      attempts: 1,
      processed_at: null,
    });
    expect((await outboxRow(harness, id)).dead_lettered_at).not.toBeNull();
  });
});

async function outboxRow(harness: PgHarness, id: string) {
  const result = await harness.owner.query<{
    attempts: number;
    processed_at: string | number | null;
    dead_lettered_at: string | number | null;
    last_error: string | null;
  }>(
    `SELECT attempts, processed_at, dead_lettered_at, last_error
     FROM outbox WHERE id = $1`,
    [id],
  );
  return result.rows[0]!;
}
