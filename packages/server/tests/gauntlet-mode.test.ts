import { describe, expect, it, vi } from 'vitest';
import type { GitHubAppClient } from '@multiplayer/github';
import { pullRequestGateFromEnv, type GitHubConnectionAdapter } from '../src/index.js';

const repository = { installationId: 42, providerRepositoryId: '9001', fullName: 'octo/throwaway' };
const SECRET = { GITHUB_WEBHOOK_SECRET: 'fixture-webhook-secret', GITHUB_APP_ID: '6099629' };

function liveConnection(): { adapter: GitHubConnectionAdapter; appClient: GitHubAppClient } {
  const appClient = {
    getPullRequest: vi.fn(async () => {
      throw new Error('live client reached');
    }),
  } as unknown as GitHubAppClient;
  return {
    adapter: { mode: 'live', userClient: {} as never, appClient },
    appClient,
  };
}

describe('Gauntlet mode from the environment', () => {
  it('defaults to the in-memory mock gate, which never touches the network', async () => {
    const gate = pullRequestGateFromEnv({}, { mode: 'disabled' });
    expect(gate.mode).toBe('mock');
    await expect(gate.port.readPullRequest(repository, 1, 'Tanduna Gauntlet')).rejects.toThrow(
      'Pull request 1 not found',
    );
    expect(pullRequestGateFromEnv({ GAUNTLET_MODE: ' mock ' }, { mode: 'disabled' }).mode).toBe('mock');
  });

  it('rejects any value other than mock or live instead of guessing', () => {
    for (const value of ['LIVE', 'github', 'true', 'disabled']) {
      expect(() => pullRequestGateFromEnv({ GAUNTLET_MODE: value, ...SECRET }, liveConnection().adapter)).toThrow(
        'GAUNTLET_MODE must be mock or live',
      );
    }
  });

  it('refuses live mode without the live GitHub App connection', () => {
    expect(() => pullRequestGateFromEnv({ GAUNTLET_MODE: 'live', ...SECRET }, { mode: 'disabled' })).toThrow(
      'GAUNTLET_MODE=live requires GITHUB_CONNECTION_MODE=live',
    );
  });

  it('refuses live mode without a webhook secret, since every delivery would be rejected', () => {
    for (const secret of [undefined, '', '   ']) {
      expect(() =>
        pullRequestGateFromEnv({ GAUNTLET_MODE: 'live', GITHUB_WEBHOOK_SECRET: secret }, liveConnection().adapter),
      ).toThrow('GAUNTLET_MODE=live requires GITHUB_WEBHOOK_SECRET');
    }
  });

  it('refuses live mode without a numeric App id, which tells our runs from impostors', () => {
    for (const appId of [undefined, '', 'abc', '0', '-3', '1.5']) {
      expect(() =>
        pullRequestGateFromEnv({ GAUNTLET_MODE: 'live', GITHUB_WEBHOOK_SECRET: 'fixture-webhook-secret', GITHUB_APP_ID: appId }, liveConnection().adapter),
      ).toThrow('GAUNTLET_MODE=live requires a numeric GITHUB_APP_ID');
    }
  });

  it('uses the installation-scoped App client of the live connection', async () => {
    const { adapter, appClient } = liveConnection();
    const gate = pullRequestGateFromEnv({ GAUNTLET_MODE: 'live', ...SECRET }, adapter);
    expect(gate.mode).toBe('live');
    await expect(gate.port.readPullRequest(repository, 7, 'Tanduna Gauntlet')).rejects.toThrow('live client reached');
    expect(appClient.getPullRequest).toHaveBeenCalledWith(42, 'octo', 'throwaway', 7);
  });

  it('fails the first N check-run writes when the dev-only fault is set, then publishes normally', async () => {
    const gate = pullRequestGateFromEnv({ GAUNTLET_FAULT_PUBLISH_FAILURES: '2' }, { mode: 'disabled' });
    const publication = {
      name: 'Tanduna Gauntlet',
      headSha: 'a'.repeat(40),
      status: 'completed',
      conclusion: 'success',
      detailsUrl: 'https://tanduna.test/q',
      externalId: 'gpr_1',
      title: 'Passed',
      summary: 'ok',
      text: 'ok',
      existingCheckRunId: null,
    } as const;
    for (const attempt of [1, 2]) {
      await expect(gate.port.publishCheck(repository, publication)).rejects.toThrow(
        `Injected publish failure ${attempt}/2 (GAUNTLET_FAULT_PUBLISH_FAILURES)`,
      );
    }
    await expect(gate.port.publishCheck(repository, publication)).resolves.toEqual({ checkRunId: '1' });
  });

  it('refuses the publish fault in production and rejects any value but a single digit 1-9', () => {
    expect(() =>
      pullRequestGateFromEnv({ GAUNTLET_FAULT_PUBLISH_FAILURES: '1', APP_ENV: 'production' }, { mode: 'disabled' }),
    ).toThrow('GAUNTLET_FAULT_PUBLISH_FAILURES is not allowed in production');
    for (const value of ['yes', '0', '10', ' 1 ', '   ', '-1']) {
      expect(() => pullRequestGateFromEnv({ GAUNTLET_FAULT_PUBLISH_FAILURES: value }, { mode: 'disabled' })).toThrow(
        'GAUNTLET_FAULT_PUBLISH_FAILURES must be a number from 1 to 9 when set',
      );
    }
    expect(pullRequestGateFromEnv({ GAUNTLET_FAULT_PUBLISH_FAILURES: '' }, { mode: 'disabled' }).mode).toBe('mock');
  });
});
