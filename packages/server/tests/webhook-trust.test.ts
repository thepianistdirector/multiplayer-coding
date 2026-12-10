import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAdapters } from '../src/app.js';
import { createTestApp } from './helpers/test-app.js';

afterEach(() => vi.unstubAllEnvs());

describe('default runtime webhook trust', () => {
  it('rejects published fixture signatures without creating durable authority', async () => {
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', '');
    const app = await createTestApp();
    const github = '{"action":"opened","number":1}';
    const githubSignature = `sha256=${createHmac('sha256', 'dev-github-webhook-secret').update(github).digest('hex')}`;
    await expect(app.applyGitHubWebhook(githubSignature, 'pull_request', github, 'forged-delivery')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('uses the configured GitHub verifier secret', () => {
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', 'test-only-github-verifier');
    const adapters = defaultAdapters();
    const body = '{}';
    expect(adapters.github.verifyWebhook(`sha256=${createHmac('sha256', 'test-only-github-verifier').update(body).digest('hex')}`, body)).toBe(true);
  });
});
