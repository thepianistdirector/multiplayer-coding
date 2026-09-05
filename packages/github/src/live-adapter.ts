import { createHmac, timingSafeEqual } from 'node:crypto';

import type { GitHubAppClient, GitHubPullRequest } from './app-client.js';
import type { DraftPullRequest, GitHubAdapter, NormalizedGitHubEvent } from './index.js';

export interface GitHubRepositoryInstallation {
  installationId: number;
  repositoryId: string;
  owner: string;
  repository: string;
}

export interface LiveGitHubAdapterOptions {
  client: GitHubAppClient;
  webhookSecret: string;
  resolveRepository(repositoryId: string): Promise<GitHubRepositoryInstallation | null>;
}

function normalizeWebhook(event: string, payload: unknown, deliveryId: string): NormalizedGitHubEvent {
  if (!deliveryId) throw new Error('GitHub delivery id is required');
  const body = (payload ?? {}) as Record<string, unknown>;
  return {
    deliveryId,
    event,
    action: typeof body.action === 'string' ? body.action : null,
    externalId: String(body.id ?? body.number ?? 'unknown'),
  };
}

function verifyWebhook(secret: string, signature: string, rawBody: string): boolean {
  const digest = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const expected = Buffer.from(digest);
  const supplied = Buffer.from(signature);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function mapPullRequest(repositoryId: string, pull: GitHubPullRequest): DraftPullRequest {
  return {
    id: pull.nodeId,
    number: pull.number,
    repositoryId,
    title: pull.title,
    body: pull.body,
    state: pull.merged ? 'merged' : pull.state,
    draft: true,
    head: pull.head.ref,
    base: pull.base.ref,
    htmlUrl: pull.htmlUrl,
    checks: [],
  };
}

async function requireRepository(
  options: LiveGitHubAdapterOptions,
  repositoryId: string,
): Promise<GitHubRepositoryInstallation> {
  const repository = await options.resolveRepository(repositoryId);
  if (!repository || repository.repositoryId !== repositoryId) {
    throw new Error(`No GitHub App installation is connected to repository ${repositoryId}`);
  }
  return repository;
}

export function createLiveGitHubAdapter(options: LiveGitHubAdapterOptions): GitHubAdapter {
  if (options.webhookSecret.trim() === '') throw new Error('GitHub webhook secret is required');

  return {
    mode: 'live',
    verifyWebhook(signature, rawBody) {
      return verifyWebhook(options.webhookSecret, signature, rawBody);
    },
    normalizeWebhook,
    async createDraftPullRequest(input) {
      const repository = await requireRepository(options, input.repositoryId);
      const pull = await options.client.createDraftPullRequest({
        installationId: repository.installationId,
        owner: repository.owner,
        repository: repository.repository,
        base: input.base,
        head: input.head,
        title: input.title,
        body: `${input.body}\n\nTask: ${input.taskId}\nRun: ${input.runId}`,
      });
      if (!pull.draft) throw new Error('GitHub created a pull request that was not a draft');
      return mapPullRequest(input.repositoryId, pull);
    },
    async listPullRequests(repositoryId) {
      const repository = await requireRepository(options, repositoryId);
      const pulls = await options.client.listPullRequests(
        repository.installationId,
        repository.owner,
        repository.repository,
        'all',
      );
      return pulls.filter((pull) => pull.draft).map((pull) => mapPullRequest(repositoryId, pull));
    },
  };
}
