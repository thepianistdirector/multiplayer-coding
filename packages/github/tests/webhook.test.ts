import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createGitHubAdapter } from '../src/index.js';

describe('GitHub adapter', () => {
  it('accepts a signed webhook and rejects a forged one', () => {
    const adapter = createGitHubAdapter({ webhookSecret: 'whsec' });
    const body = '{"action":"opened","number":1}';
    const good = `sha256=${createHmac('sha256', 'whsec').update(body).digest('hex')}`;
    const bad = `sha256=${createHmac('sha256', 'other').update(body).digest('hex')}`;
    expect(adapter.verifyWebhook(good, body)).toBe(true);
    expect(adapter.verifyWebhook(bad, body)).toBe(false);
    expect(adapter.mode).toBe('mock');
  });

  it('uses the explicit delivery id and ignores a missing body delivery_id', () => {
    const adapter = createGitHubAdapter();
    const payload = { action: 'opened', number: 1 };
    const first = adapter.normalizeWebhook('pull_request', payload, 'del_1');
    const replay = adapter.normalizeWebhook('pull_request', payload, 'del_1');
    expect(first.deliveryId).toBe('del_1');
    expect(replay.deliveryId).toBe(first.deliveryId);
    const other = adapter.normalizeWebhook('pull_request', { action: 'opened' }, 'del_2');
    expect(other.deliveryId).not.toBe(first.deliveryId);
    expect(() => adapter.normalizeWebhook('pull_request', payload, '')).toThrow(/delivery id is required/);
  });

  it('creates a draft PR and never marks it merged', async () => {
    const adapter = createGitHubAdapter();
    const pr = await adapter.createDraftPullRequest({
      repositoryId: 'repo-1',
      repositoryName: 'neon/colony',
      base: 'main',
      head: 'agent/flora-1',
      title: 'Flora sim',
      body: 'Draft from runner',
      taskId: 'task-1',
      runId: 'run-1',
    });
    expect(pr.draft).toBe(true);
    expect(pr.state).toBe('open');
    expect(pr.htmlUrl).toContain('/pull/');
  });
});
