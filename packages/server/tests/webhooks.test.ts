import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { createGitHubAdapter } from '@multiplayer/github';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { createTestApp } from './helpers/test-app.js';

function signGitHub(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

describe('webhook idempotency', () => {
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
