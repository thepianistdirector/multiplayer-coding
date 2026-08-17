import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { billingGrantPrefix, createBillingAdapter } from '@multiplayer/billing';
import { createGitHubAdapter } from '@multiplayer/github';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { emptyDatabase } from '../src/models.js';
import { seedApp } from '../src/seed.js';

function signBilling(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function signGitHub(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

function sha256(body: string): string {
  return createHash('sha256').update(body).digest('hex');
}

describe('webhook idempotency and cancellation', () => {
  it('replays the same billing delivery once and cancel expires only that subscription', async () => {
    const billing = createBillingAdapter({ webhookSecret: 'ls' });
    const app = new MultiplayerApp(emptyDatabase(), { ...defaultAdapters(), billing });
    await seedApp(app);
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;
    const before = app.projectEntitlements(neon.id).numeric.active_build_slots ?? 0;

    const passBody = JSON.stringify({
      meta: {
        event_name: 'order_created',
        custom_data: { plan_key: 'capacity_pass', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'ord_live', attributes: { variant_id: 'var_pass' } },
    });
    const passSig = signBilling('ls', passBody);
    const first = app.applyBillingWebhook(passSig, passBody);
    expect(first.duplicate).toBe(false);
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(before + 10);
    const replay = app.applyBillingWebhook(passSig, passBody);
    expect(replay.duplicate).toBe(true);
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(before + 10);
    expect(
      app.db.webhookDeliveries.filter((item) => item.source === 'billing' && item.id === sha256(passBody)),
    ).toHaveLength(1);

    const subBody = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_live', attributes: { variant_id: 'var_boost' } },
    });
    app.applyBillingWebhook(signBilling('ls', subBody), subBody);
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(30);

    const cancelBody = JSON.stringify({
      meta: {
        event_name: 'subscription_cancelled',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_live', attributes: { variant_id: 'var_boost' } },
    });
    const grantCount = app.db.grants.length;
    const cancelled = app.applyBillingWebhook(signBilling('ls', cancelBody), cancelBody);
    expect(cancelled.duplicate).toBe(false);
    expect(app.db.grants.length).toBe(grantCount);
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
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(15);
  });

  it('treats created then cancelled with the same data.id as distinct deliveries', async () => {
    const billing = createBillingAdapter({ webhookSecret: 'ls' });
    const app = new MultiplayerApp(emptyDatabase(), { ...defaultAdapters(), billing });
    await seedApp(app);
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;

    const createdBody = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_same', attributes: { variant_id: 'var_boost' } },
    });
    const created = app.applyBillingWebhook(signBilling('ls', createdBody), createdBody);
    expect(created.duplicate).toBe(false);
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(20);

    const cancelledBody = JSON.stringify({
      meta: {
        event_name: 'subscription_cancelled',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: neon.id },
      },
      data: { id: 'sub_same', attributes: { variant_id: 'var_boost' } },
    });
    const cancelled = app.applyBillingWebhook(signBilling('ls', cancelledBody), cancelledBody);
    expect(cancelled.duplicate).toBe(false);
    expect(
      app.db.grants
        .filter((grant) => grant.id.startsWith(billingGrantPrefix('sub_same')))
        .every((grant) => grant.expiresAt !== null),
    ).toBe(true);
    expect(app.projectEntitlements(neon.id).numeric.active_build_slots).toBe(5);
  });

  it('rejects a billing payload without data.id', async () => {
    const billing = createBillingAdapter({ webhookSecret: 'ls' });
    const app = new MultiplayerApp(emptyDatabase(), { ...defaultAdapters(), billing });
    const body = JSON.stringify({
      meta: { event_name: 'subscription_created', custom_data: { plan_key: 'project_boost' } },
      data: { attributes: {} },
    });
    expect(() => app.applyBillingWebhook(signBilling('ls', body), body)).toThrow(DomainError);
    try {
      app.applyBillingWebhook(signBilling('ls', body), body);
      throw new Error('expected INVALID_INPUT');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INVALID_INPUT');
    }
  });

  it('persists a GitHub delivery id from the header and discards the replay', () => {
    const github = createGitHubAdapter({ webhookSecret: 'whsec' });
    const app = new MultiplayerApp(emptyDatabase(), { ...defaultAdapters(), github });
    const body = JSON.stringify({ action: 'opened', number: 1 });
    const sig = signGitHub('whsec', body);
    const first = app.applyGitHubWebhook(sig, 'pull_request', body, 'del_1');
    expect(first.duplicate).toBe(false);
    expect(first.deliveryId).toBe('del_1');
    const replay = app.applyGitHubWebhook(sig, 'pull_request', body, 'del_1');
    expect(replay.duplicate).toBe(true);
    expect(app.db.webhookDeliveries.filter((item) => item.source === 'github')).toHaveLength(1);
  });

  it('rejects a GitHub webhook that has no delivery id', () => {
    const github = createGitHubAdapter({ webhookSecret: 'whsec' });
    const app = new MultiplayerApp(emptyDatabase(), { ...defaultAdapters(), github });
    const body = JSON.stringify({ action: 'opened', number: 1 });
    const sig = signGitHub('whsec', body);
    expect(() => app.applyGitHubWebhook(sig, 'pull_request', body, '')).toThrow(DomainError);
    try {
      app.applyGitHubWebhook(sig, 'pull_request', body, '');
      throw new Error('expected INVALID_INPUT');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INVALID_INPUT');
    }
  });
});
