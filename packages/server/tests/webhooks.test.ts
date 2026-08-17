import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { billingGrantPrefix, createBillingAdapter } from '@multiplayer/billing';
import { createGitHubAdapter } from '@multiplayer/github';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { seedApp } from '../src/seed.js';
import { createTestApp } from './helpers/test-app.js';

function signBilling(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function signGitHub(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

describe('webhook idempotency and cancellation', () => {
  it('replays the same billing delivery once and cancel expires only that subscription', async () => {
    const billing = createBillingAdapter({ webhookSecret: 'ls' });
    const app = await createTestApp({ adapters: { ...defaultAdapters(), billing } });
    await seedApp(app);
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    const before = (await app.projectEntitlements(neon.id)).numeric.active_build_slots ?? 0;

    const passBody = JSON.stringify({
      meta: {
        event_name: 'order_created',
        custom_data: { plan_key: 'capacity_pass', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'ord_live', attributes: { variant_id: 'var_pass' } },
    });
    const passSig = signBilling('ls', passBody);
    const first = await app.applyBillingWebhook(passSig, passBody);
    expect(first.duplicate).toBe(false);
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(before + 10);
    const replay = await app.applyBillingWebhook(passSig, passBody);
    expect(replay.duplicate).toBe(true);
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(before + 10);
    if (app instanceof MultiplayerApp) {
      expect(
        app.db.webhookDeliveries.filter((item) => item.source === 'billing' && item.id === first.deliveryId),
      ).toHaveLength(1);
    }
    // PgApp: UNIQUE(webhook_deliveries.source, id) is the idempotency backstop; duplicate flag already asserted.

    const subBody = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_live', attributes: { variant_id: 'var_boost' } },
    });
    await app.applyBillingWebhook(signBilling('ls', subBody), subBody);
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(30);

    const cancelBody = JSON.stringify({
      meta: {
        event_name: 'subscription_cancelled',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_live', attributes: { variant_id: 'var_boost' } },
    });
    const cancelled = await app.applyBillingWebhook(signBilling('ls', cancelBody), cancelBody);
    expect(cancelled.duplicate).toBe(false);
    if (app instanceof MultiplayerApp) {
      expect(
        app.db.grants
          .filter((grant) => grant.id.startsWith(billingGrantPrefix('sub_live')))
          .every((grant) => grant.expiresAt !== null),
      ).toBe(true);
      expect(
        app.db.grants
          .filter((grant) => grant.id.startsWith(billingGrantPrefix('ord_live')))
          .every((grant) => grant.expiresAt === null || grant.expiresAt > Date.now()),
      ).toBe(true);
    }
    // PgApp: grant-row inspection is in-memory only; quota after cancel is the contract assertion.
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(15);
  });

  it('treats created then cancelled with the same data.id as distinct deliveries', async () => {
    const billing = createBillingAdapter({ webhookSecret: 'ls' });
    const app = await createTestApp({ adapters: { ...defaultAdapters(), billing } });
    await seedApp(app);
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');

    const createdBody = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_same', attributes: { variant_id: 'var_boost' } },
    });
    const created = await app.applyBillingWebhook(signBilling('ls', createdBody), createdBody);
    expect(created.duplicate).toBe(false);
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(20);

    const cancelledBody = JSON.stringify({
      meta: {
        event_name: 'subscription_cancelled',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_same', attributes: { variant_id: 'var_boost' } },
    });
    const cancelled = await app.applyBillingWebhook(signBilling('ls', cancelledBody), cancelledBody);
    expect(cancelled.duplicate).toBe(false);
    if (app instanceof MultiplayerApp) {
      expect(
        app.db.grants
          .filter((grant) => grant.id.startsWith(billingGrantPrefix('sub_same')))
          .every((grant) => grant.expiresAt !== null),
      ).toBe(true);
    }
    expect((await app.projectEntitlements(neon.id)).numeric.active_build_slots).toBe(5);
  });

  it('rejects a billing payload without data.id', async () => {
    const billing = createBillingAdapter({ webhookSecret: 'ls' });
    const app = await createTestApp({ adapters: { ...defaultAdapters(), billing } });
    const body = JSON.stringify({
      meta: { event_name: 'subscription_created', custom_data: { plan_key: 'project_boost' } },
      data: { attributes: {} },
    });
    await expect(app.applyBillingWebhook(signBilling('ls', body), body)).rejects.toThrow(DomainError);
    try {
      await app.applyBillingWebhook(signBilling('ls', body), body);
      throw new Error('expected INVALID_INPUT');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INVALID_INPUT');
    }
  });

  it('persists a GitHub delivery id from the header and discards the replay', async () => {
    const github = createGitHubAdapter({ webhookSecret: 'whsec' });
    const app = await createTestApp({ adapters: { ...defaultAdapters(), github } });
    const body = JSON.stringify({ action: 'opened', number: 1 });
    const sig = signGitHub('whsec', body);
    const first = await app.applyGitHubWebhook(sig, 'pull_request', body, 'del_1');
    expect(first.duplicate).toBe(false);
    expect(first.deliveryId).toBe('del_1');
    const replay = await app.applyGitHubWebhook(sig, 'pull_request', body, 'del_1');
    expect(replay.duplicate).toBe(true);
    if (app instanceof MultiplayerApp) {
      expect(app.db.webhookDeliveries.filter((item) => item.source === 'github')).toHaveLength(1);
    }
  });

  it('rejects a GitHub webhook that has no delivery id', async () => {
    const github = createGitHubAdapter({ webhookSecret: 'whsec' });
    const app = await createTestApp({ adapters: { ...defaultAdapters(), github } });
    const body = JSON.stringify({ action: 'opened', number: 1 });
    const sig = signGitHub('whsec', body);
    await expect(app.applyGitHubWebhook(sig, 'pull_request', body, '')).rejects.toThrow(DomainError);
    try {
      await app.applyGitHubWebhook(sig, 'pull_request', body, '');
      throw new Error('expected INVALID_INPUT');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INVALID_INPUT');
    }
  });
});
