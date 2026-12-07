import { configuredWebhookSecret } from '@multiplayer/config';
import {
  createGitHubPullRequestGate,
  createMockPullRequestGate,
  type PullRequestGatePort,
} from '@multiplayer/github';
import type { GitHubConnectionAdapter } from './source-control.js';

export type GauntletMode = 'mock' | 'live';

export interface ConfiguredPullRequestGate {
  mode: GauntletMode;
  port: PullRequestGatePort;
}

/**
 * Chooses the Gauntlet's pull-request port. Mock is the default and never touches the network.
 * Live reuses the App client of `GITHUB_CONNECTION_MODE=live` (no new credential) and refuses to
 * start without it or without a webhook secret, because a live gate that can never be reached by a
 * verified delivery would only look configured.
 */
export function pullRequestGateFromEnv(
  env: NodeJS.Dict<string>,
  connection: GitHubConnectionAdapter,
): ConfiguredPullRequestGate {
  const mode = env.GAUNTLET_MODE?.trim() || 'mock';
  if (mode === 'mock') return { mode, port: createMockPullRequestGate() };
  if (mode !== 'live') throw new Error('GAUNTLET_MODE must be mock or live');
  if (connection.mode !== 'live') {
    throw new Error('GAUNTLET_MODE=live requires GITHUB_CONNECTION_MODE=live');
  }
  if (!configuredWebhookSecret(env.GITHUB_WEBHOOK_SECRET)) {
    throw new Error('GAUNTLET_MODE=live requires GITHUB_WEBHOOK_SECRET');
  }
  return { mode, port: createGitHubPullRequestGate(connection.appClient) };
}
