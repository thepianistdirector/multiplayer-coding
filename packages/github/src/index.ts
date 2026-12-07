import { createHmac, timingSafeEqual } from 'node:crypto';

export interface GitHubAdapter {
  mode: 'mock' | 'live';
  verifyWebhook(signature: string, rawBody: string): boolean;
  normalizeWebhook(event: string, payload: unknown, deliveryId: string): NormalizedGitHubEvent;
  createDraftPullRequest(input: CreateDraftPrInput): Promise<DraftPullRequest>;
  listPullRequests(repositoryId: string): Promise<DraftPullRequest[]>;
}

export interface CreateDraftPrInput {
  repositoryId: string;
  repositoryName: string;
  base: string;
  head: string;
  title: string;
  body: string;
  taskId: string;
  runId: string;
}

export interface DraftPullRequest {
  id: string;
  number: number;
  repositoryId: string;
  title: string;
  body: string;
  state: 'open' | 'closed' | 'merged';
  draft: true;
  head: string;
  base: string;
  htmlUrl: string;
  checks: Array<{ name: string; status: 'queued' | 'in_progress' | 'completed'; conclusion: string | null }>;
}

export interface NormalizedGitHubEvent {
  deliveryId: string;
  event: string;
  action: string | null;
  externalId: string;
}

export interface GitHubAdapterOptions {
  mode?: 'mock' | 'live';
  webhookSecret?: string;
}

export function createGitHubAdapter(options: GitHubAdapterOptions = {}): GitHubAdapter {
  const mode = options.mode ?? 'mock';
  if (mode === 'live') {
    throw new Error('Live GitHub mode requires createLiveGitHubAdapter with an installation-scoped API client');
  }
  const secret = options.webhookSecret;
  const pulls = new Map<string, DraftPullRequest>();
  let nextNumber = 1;

  return {
    mode,
    verifyWebhook(signature: string, rawBody: string) {
      if (!secret?.trim()) return false;
      const digest = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
      const left = Buffer.from(digest);
      const right = Buffer.from(signature);
      if (left.length !== right.length) return false;
      return timingSafeEqual(left, right);
    },
    normalizeWebhook(event, payload, deliveryId) {
      if (!deliveryId) {
        throw new Error('GitHub delivery id is required');
      }
      const body = (payload ?? {}) as Record<string, unknown>;
      return {
        deliveryId,
        event,
        action: typeof body.action === 'string' ? body.action : null,
        externalId: String(body.id ?? body.number ?? 'unknown'),
      };
    },
    async createDraftPullRequest(input) {
      const pr: DraftPullRequest = {
        id: `pr_${input.repositoryId}_${nextNumber}`,
        number: nextNumber,
        repositoryId: input.repositoryId,
        title: input.title,
        body: `${input.body}\n\nTask: ${input.taskId}\nRun: ${input.runId}`,
        state: 'open',
        draft: true,
        head: input.head,
        base: input.base,
        htmlUrl: `https://github.com/${input.repositoryName}/pull/${nextNumber}`,
        checks: [{ name: 'simulate', status: 'completed', conclusion: 'success' }],
      };
      nextNumber += 1;
      pulls.set(pr.id, pr);
      return pr;
    },
    async listPullRequests(repositoryId) {
      return [...pulls.values()].filter((pr) => pr.repositoryId === repositoryId);
    },
  };
}

export function verifyGitHubWebhook(secret: string, signature: string, rawBody: string): boolean {
  return createGitHubAdapter({ webhookSecret: secret }).verifyWebhook(signature, rawBody);
}

export * from './app-client.js';
export * from './live-adapter.js';

export * from './user-client.js';

export * from './source-observation.js';

export * from './feedback-issues.js';

export * from './pull-request-gate.js';
