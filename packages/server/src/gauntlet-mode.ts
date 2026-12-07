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
  const fault = env.GAUNTLET_FAULT_PUBLISH_FAILURES;
  if (fault === undefined || fault === '') return gate;
  if (!/^[1-9]$/.test(fault)) {
    throw new Error('GAUNTLET_FAULT_PUBLISH_FAILURES must be a number from 1 to 9 when set');
  }
  if (env.APP_ENV === 'production') {
    throw new Error('GAUNTLET_FAULT_PUBLISH_FAILURES is not allowed in production');
  }
  return { mode: gate.mode, port: failFirstPublishes(gate.port, Number(fault)) };
}

/**
 * Development-only fault for the live recovery check: the first `count` check-run writes of this
 * process fail before reaching GitHub, leaving the stored verdict FAILED. The webhook route runs
 * reconcileGauntlet right after each delivery, so 1 is recovered within the same delivery and 2
 * (with a single pull request) leaves the row FAILED until the next verified delivery.
 */
function failFirstPublishes(port: PullRequestGatePort, count: number): PullRequestGatePort {
  let failed = 0;
  return {
    readPullRequest: (repository, number, ownCheckName) => port.readPullRequest(repository, number, ownCheckName),
    async publishCheck(repository, publication) {
      if (failed < count) {
        failed += 1;
        throw new Error(`Injected publish failure ${failed}/${count} (GAUNTLET_FAULT_PUBLISH_FAILURES)`);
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
  // The App id tells this App's own runs from a same-named run of another App.
  const appId = Number(env.GITHUB_APP_ID?.trim() || Number.NaN);
  if (!Number.isSafeInteger(appId) || appId <= 0) throw new Error('GAUNTLET_MODE=live requires a numeric GITHUB_APP_ID');
  return { mode, port: createGitHubPullRequestGate(connection.appClient, appId) };
}
