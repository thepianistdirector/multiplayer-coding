import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createGitHubAdapter } from '@multiplayer/github';
import { defaultAdapters } from '../../src/app.js';
import { withActor, withService } from '../../src/pg/client.js';
import { enqueueUserNotification } from '../../src/pg/economy.js';
import { PgApp } from '../../src/pg/app.js';
import { drainOutbox, processOutboxJob } from '../../src/pg/outbox.js';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

function signGitHub(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

function webhookApp(harness: PgHarness): PgApp {
  return new PgApp({
    pool: harness.app.pool,
    servicePool: harness.app.servicePool,
    adapters: {
      ...defaultAdapters(),
      github: createGitHubAdapter({ webhookSecret: 'whsec' }),
    },
  });
}

describe.skipIf(!PG_ENABLED)('economy pg', () => {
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

  it('persists a GitHub delivery id from the header and discards the replay', async () => {
    const app = webhookApp(harness);
    const body = JSON.stringify({ action: 'opened', number: 1 });
    const sig = signGitHub('whsec', body);
    const first = await app.applyGitHubWebhook(sig, 'pull_request', body, 'del_1');
    expect(first.duplicate).toBe(false);
    expect(first.deliveryId).toBe('del_1');
    const replay = await app.applyGitHubWebhook(sig, 'pull_request', body, 'del_1');
    expect(replay.duplicate).toBe(true);
    const rows = await harness.owner.query(
      `SELECT id FROM webhook_deliveries WHERE source = 'github'`,
    );
    expect(rows.rowCount).toBe(1);
    // Only the server's trusted role may record a delivery; the request role cannot.
    await expect(
      withActor(harness.app.pool, null, (tx) =>
        tx.query(`INSERT INTO webhook_deliveries (id, source, received_at) VALUES ($1, 'github', $2)`, [
          'del_forged',
          Date.now(),
        ]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(app.applyGitHubWebhook(sig, 'pull_request', body, '')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('guards applyPlan like app.ts', async () => {
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
    });
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });
    await insertUser(harness.owner, {
      id: 'usr_founder',
      email: 'founder@local.test',
      username: 'founder',
    });

    const project = await harness.app.createSeedProject('usr_bob', projectInput('neon-colony'));
    const org = await harness.app.createOrganization('usr_founder', {
      name: 'Aster Labs',
      slug: 'aster-labs',
    });

    await expect(
      harness.app.applyPlan('usr_alice', 'project', project.id, 'project_boost'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      harness.app.applyPlan('usr_alice', 'user', 'usr_bob', 'builder_plus'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      harness.app.applyPlan('usr_alice', 'organization', org.id, 'project_scale'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await harness.app.applyPlan('usr_alice', 'user', 'usr_alice', 'builder_plus');
    expect((await harness.app.userEntitlements('usr_alice')).numeric.max_personal_runners).toBe(5);
    await harness.app.applyPlan('usr_bob', 'project', project.id, 'project_boost');
    expect((await harness.app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(20);
    await harness.app.applyPlan('usr_founder', 'organization', org.id, 'project_scale');
  });

  it('returns inbox notifications newest first after the outbox drainer writes them', async () => {
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
    });
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });

    await withService(harness.app.servicePool, 'usr_alice', async (tx) => {
      await enqueueUserNotification(tx, 'usr_alice', 'Older', 'first');
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await withService(harness.app.servicePool, 'usr_alice', async (tx) => {
      await enqueueUserNotification(tx, 'usr_alice', 'Newer', 'second');
      await enqueueUserNotification(tx, 'usr_bob', 'Other', 'hidden');
    });

    expect(await harness.app.inbox('usr_alice')).toEqual([]);
    await drainOutbox(harness.app.servicePool, processOutboxJob, { batchSize: 10, maxAttempts: 5 });

    const items = await harness.app.inbox('usr_alice');
    expect(items.map((item) => item.title)).toEqual(['Newer', 'Older']);
    expect(items.every((item) => item.userId === 'usr_alice')).toBe(true);
    expect(items.every((item) => item.read === false)).toBe(true);
    expect((await harness.app.inbox('usr_bob')).map((item) => item.title)).toEqual(['Other']);
  });
});
