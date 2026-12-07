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
  const gate = selectGate(env, connection);
  const fault = env.GAUNTLET_FAULT_PUBLISH_ONCE?.trim();
  if (!fault) return gate;
  if (fault !== '1') throw new Error('GAUNTLET_FAULT_PUBLISH_ONCE must be 1 when set');
  if (env.APP_ENV === 'production') {
    throw new Error('GAUNTLET_FAULT_PUBLISH_ONCE is not allowed in production');
  }
  return { mode: gate.mode, port: failFirstPublish(gate.port) };
}

/**
 * Development-only fault for the live recovery check: the first check-run write of this process
 * fails before reaching GitHub, so the stored verdict is left FAILED for reconcileGauntlet.
 */
function failFirstPublish(port: PullRequestGatePort): PullRequestGatePort {
  let armed = true;
  return {
    readPullRequest: (repository, number, ownCheckName) => port.readPullRequest(repository, number, ownCheckName),
    async publishCheck(repository, publication) {
      if (armed) {
        armed = false;
        throw new Error('Injected publish failure (GAUNTLET_FAULT_PUBLISH_ONCE)');
      }
      return port.publishCheck(repository, publication);
    },
  };
}

function selectGate(env: NodeJS.Dict<string>, connection: GitHubConnectionAdapter): ConfiguredPullRequestGate {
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
