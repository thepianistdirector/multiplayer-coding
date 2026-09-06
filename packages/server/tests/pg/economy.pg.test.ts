import { createHash, createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { billingGrantPrefix, createBillingAdapter } from '@multiplayer/billing';
import { DomainError } from '@multiplayer/domain';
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

function signBilling(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function signGitHub(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

function sha256(body: string): string {
  return createHash('sha256').update(body).digest('hex');
}

function webhookApp(harness: PgHarness): PgApp {
  return new PgApp({
    pool: harness.app.pool,
    servicePool: harness.app.servicePool,
    adapters: {
      ...defaultAdapters(),
      billing: createBillingAdapter({ webhookSecret: 'ls' }),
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

  it('replays the same billing body once via UNIQUE(source, id) and cancel expires only that subscription', async () => {
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });
    const project = await harness.app.createSeedProject('usr_bob', projectInput('neon-colony'));
    const app = webhookApp(harness);
    const before = (await app.projectEntitlements(project.id)).numeric.active_build_slots ?? 0;

    const passBody = JSON.stringify({
      meta: {
        event_name: 'order_created',
        custom_data: { plan_key: 'capacity_pass', subject_type: 'project', subject_id: project.id },
      },
      data: { id: 'ord_live', attributes: { variant_id: 'var_pass' } },
    });
    const first = await app.applyBillingWebhook(signBilling('ls', passBody), passBody);
    expect(first.duplicate).toBe(false);
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(before + 10);

    const replay = await app.applyBillingWebhook(signBilling('ls', passBody), passBody);
    expect(replay.duplicate).toBe(true);
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(before + 10);

    const deliveries = await harness.owner.query(
      `SELECT id FROM webhook_deliveries WHERE source = 'billing' AND id = $1`,
      [sha256(passBody)],
    );
    expect(deliveries.rowCount).toBe(1);
    await expect(
      withActor(harness.app.pool, null, (tx) =>
        tx.query(
          `INSERT INTO webhook_deliveries (id, source, received_at)
           VALUES ($1, 'billing', $2)
           ON CONFLICT (source, id) DO NOTHING
           RETURNING id`,
          [sha256(passBody), Date.now()],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });

    const subBody = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: project.id },
      },
      data: { id: 'sub_live', attributes: { variant_id: 'var_boost' } },
    });
    await app.applyBillingWebhook(signBilling('ls', subBody), subBody);
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(30);

    const cancelBody = JSON.stringify({
      meta: {
        event_name: 'subscription_cancelled',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: project.id },
      },
      data: { id: 'sub_live', attributes: { variant_id: 'var_boost' } },
    });
    const grantCount = await harness.owner.query('SELECT count(*)::int AS n FROM entitlement_grants');
    const cancelled = await app.applyBillingWebhook(signBilling('ls', cancelBody), cancelBody);
    expect(cancelled.duplicate).toBe(false);
    const afterCancel = await harness.owner.query('SELECT count(*)::int AS n FROM entitlement_grants');
    expect(afterCancel.rows[0]?.n).toBe(grantCount.rows[0]?.n);

    const subGrants = await harness.owner.query<{ id: string; expires_at: string | number | null }>(
      `SELECT id, expires_at FROM entitlement_grants WHERE starts_with(id, $1)`,
      [billingGrantPrefix('sub_live')],
    );
    expect(subGrants.rows.length).toBeGreaterThan(0);
    expect(subGrants.rows.every((row) => row.expires_at !== null)).toBe(true);

    const passGrants = await harness.owner.query<{ expires_at: string | number | null }>(
      `SELECT expires_at FROM entitlement_grants WHERE starts_with(id, $1)`,
      [billingGrantPrefix('ord_live')],
    );
    expect(
      passGrants.rows.every((row) => row.expires_at === null || Number(row.expires_at) > Date.now()),
    ).toBe(true);
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(15);
  });

  it('treats created then cancelled with the same data.id as distinct deliveries', async () => {
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });
    const project = await harness.app.createSeedProject('usr_bob', projectInput('neon-colony'));
    const app = webhookApp(harness);

    const createdBody = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: project.id },
      },
      data: { id: 'sub_same', attributes: { variant_id: 'var_boost' } },
    });
    const created = await app.applyBillingWebhook(signBilling('ls', createdBody), createdBody);
    expect(created.duplicate).toBe(false);
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(20);

    const cancelledBody = JSON.stringify({
      meta: {
        event_name: 'subscription_cancelled',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: project.id },
      },
      data: { id: 'sub_same', attributes: { variant_id: 'var_boost' } },
    });
    const cancelled = await app.applyBillingWebhook(signBilling('ls', cancelledBody), cancelledBody);
    expect(cancelled.duplicate).toBe(false);
    expect(created.deliveryId).not.toBe(cancelled.deliveryId);

    const grants = await harness.owner.query<{ expires_at: string | number | null }>(
      `SELECT expires_at FROM entitlement_grants WHERE starts_with(id, $1)`,
      [billingGrantPrefix('sub_same')],
    );
    expect(grants.rows.every((row) => row.expires_at !== null)).toBe(true);
    expect((await app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(5);
  });

  it('rejects forged billing payloads and missing data.id', async () => {
    const app = webhookApp(harness);
    const body = JSON.stringify({
      meta: { event_name: 'subscription_created', custom_data: { plan_key: 'project_boost' } },
      data: { attributes: {} },
    });
    await expect(app.applyBillingWebhook('deadbeef', body)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(app.applyBillingWebhook(signBilling('ls', body), body)).rejects.toBeInstanceOf(
      DomainError,
    );
    await expect(app.applyBillingWebhook(signBilling('ls', body), body)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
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
    await expect(app.applyGitHubWebhook(sig, 'pull_request', body, '')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('derives treasury balance from consecutive credits and denies ledger UPDATE as app_user', async () => {
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
    });
    const project = await harness.app.createSeedProject('usr_bob', projectInput('neon-colony'));

    const first = await harness.app.creditTreasury('usr_bob', project.id, 100, 'seed-credit');
    expect(first.balanceMicro).toBe(100);
    const second = await harness.app.creditTreasury('usr_bob', project.id, 250, 'seed-credit');
    expect(second.balanceMicro).toBe(350);

    const summed = await withActor(harness.app.pool, 'usr_bob', async (tx) => {
      const result = await tx.query<{ balance_micro: string | number }>(
        `SELECT COALESCE(SUM(amount_micro), 0)::bigint AS balance_micro
         FROM credit_ledger WHERE account_id = $1`,
        [first.id],
      );
      return Number(result.rows[0]?.balance_micro);
    });
    expect(summed).toBe(350);

    const ledgerId = await withActor(harness.app.pool, 'usr_bob', async (tx) => {
      const result = await tx.query<{ id: string }>(
        'SELECT id FROM credit_ledger WHERE account_id = $1 ORDER BY created_at ASC LIMIT 1',
        [first.id],
      );
      return result.rows[0]?.id;
    });
    expect(ledgerId).toBeTruthy();
    await expect(
      withActor(harness.app.pool, 'usr_bob', (tx) =>
        tx.query('UPDATE credit_ledger SET amount_micro = 0 WHERE id = $1', [ledgerId]),
      ),
    ).rejects.toThrow();

    await expect(
      harness.app.creditTreasury('usr_alice', project.id, 10, 'seed-credit'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      harness.app.creditTreasury('usr_bob', project.id, 10, 'withdraw'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('guards applyPlan, createJam, addJamTrack, and scoreSubmission like app.ts', async () => {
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
      id: 'usr_sponsor',
      email: 'sponsor@local.test',
      username: 'sponsor',
      isJamHost: true,
    });
    await insertUser(harness.owner, {
      id: 'usr_named_sponsor',
      email: 'named@local.test',
      username: 'namedsponsor',
    });
    await insertUser(harness.owner, {
      id: 'usr_founder',
      email: 'founder@local.test',
      username: 'founder',
    });

    const project = await harness.app.createSeedProject('usr_bob', projectInput('neon-colony'));
    const pixel = await harness.app.createSeedProject('usr_alice', projectInput('pixel-commons'));
    const org = await harness.app.createOrganization('usr_founder', {
      name: 'Aster Labs',
      slug: 'aster-labs',
    });

    await expect(
      harness.app.createJam('usr_alice', {
        slug: 'nope',
        name: 'Nope',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      harness.app.createJam('usr_named_sponsor', {
        slug: 'still-nope',
        name: 'Nope',
        description: 'd',
        startsAt: 1,
        endsAt: 2,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const jam = await harness.app.createJam('usr_sponsor', {
      slug: 'hosted-jam',
      name: 'Hosted',
      description: 'd',
      startsAt: Date.now() - 1000,
      endsAt: Date.now() + 86_400_000,
    });
    expect(jam.slug).toBe('hosted-jam');

    await expect(harness.app.addJamTrack('usr_alice', jam.id, 'Illegal')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect((await harness.app.addJamTrack('usr_sponsor', jam.id, 'Audio')).name).toBe('Audio');

    const team = await harness.app.registerJamTeam('usr_alice', jam.id, 'Lanterns', pixel.id);
    const submission = await harness.app.submitJam(
      'usr_alice',
      team.id,
      'Lantern District',
      'https://demo.local/lanterns',
    );
    await expect(
      harness.app.scoreSubmission('usr_alice', submission.id, 1, 'nope'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await harness.app.scoreSubmission('usr_sponsor', submission.id, 9, 'playable')).score).toBe(
      9,
    );
    expect((await harness.app.scoreSubmission('usr_sponsor', submission.id, 8, 'revised')).score).toBe(
      8,
    );

    const gallery = await harness.app.jamGallery(jam.id);
    expect(gallery).toHaveLength(1);
    expect(gallery[0]?.averageScore).toBe(8);
    expect(gallery[0]?.title).toBe('Lantern District');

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
