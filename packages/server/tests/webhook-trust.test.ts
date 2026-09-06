import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAdapters } from '../src/app.js';
import { createTestApp } from './helpers/test-app.js';

afterEach(() => vi.unstubAllEnvs());

describe('default runtime webhook trust', () => {
  it('rejects published fixture signatures without creating durable authority', async () => {
    vi.stubEnv('LEMONSQUEEZY_WEBHOOK_SECRET', '');
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', '');
    const app = await createTestApp();
    const billing = JSON.stringify({ meta: { event_name: 'subscription_created', custom_data: {
      plan_key: 'project_boost', subject_type: 'project', subject_id: 'unrelated-project',
    } }, data: { id: 'forged-subscription' } });
    const signature = createHmac('sha256', 'dev-lemonsqueezy-secret').update(billing).digest('hex');
    await expect(app.applyBillingWebhook(signature, billing)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    const github = '{"action":"opened","number":1}';
    const githubSignature = `sha256=${createHmac('sha256', 'dev-github-webhook-secret').update(github).digest('hex')}`;
    await expect(app.applyGitHubWebhook(githubSignature, 'pull_request', github, 'forged-delivery')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('uses independently configured verifier secrets for both providers', () => {
    vi.stubEnv('LEMONSQUEEZY_WEBHOOK_SECRET', 'test-only-billing-verifier');
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', 'test-only-github-verifier');
    const adapters = defaultAdapters();
    const body = '{}';
    expect(adapters.billing.verifyWebhook(createHmac('sha256', 'test-only-billing-verifier').update(body).digest('hex'), body)).toBe(true);
    expect(adapters.github.verifyWebhook(`sha256=${createHmac('sha256', 'test-only-github-verifier').update(body).digest('hex')}`, body)).toBe(true);
  });
});
