import * as feedback from './feedback.js';
import { feedbackAdapterFromEnv } from './feedback-adapter.js';
import * as sourceControl from './source-control.js';
import type { TaskPublicationReviewRecovery } from './task-publication-types.js';
import type { TaskPublicationReviewAdapter } from './task-publication-review.js';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { createGitHubAdapter, createMockPullRequestGate, type GitHubAdapter, type PullRequestGatePort } from '@multiplayer/github';
import { createMemoryObjectStore, type ObjectStore } from '@multiplayer/storage';
import { configuredWebhookSecret } from '@multiplayer/config';
import { createAnalyticsAdapter, type AnalyticsAdapter } from './analytics.js';

export interface AppAdapters {
  feedback?: feedback.FeedbackAdapter | undefined;
  taskPlanningEvidence?: import('./task-planning-requirements.js').TaskPlanningEvidenceAdapter;
  taskPublicationReview?: TaskPublicationReviewAdapter;
  taskPublicationReviewRecovery?: TaskPublicationReviewRecovery;
  githubConnection: sourceControl.GitHubConnectionAdapter;
  github: GitHubAdapter;
  /** Reads pull requests and publishes the Gauntlet check run. Absent: the Gauntlet does not run. */
  pullRequestGate?: PullRequestGatePort;
  storage: ObjectStore;
  analytics?: AnalyticsAdapter;
}

export function defaultAdapters(): AppAdapters {
  const githubWebhookSecret = configuredWebhookSecret(process.env.GITHUB_WEBHOOK_SECRET);
  return {
    feedback: feedbackAdapterFromEnv(),
    github: createGitHubAdapter({ mode: 'mock', ...(githubWebhookSecret ? { webhookSecret: githubWebhookSecret } : {}) }),
    pullRequestGate: createMockPullRequestGate(),
    githubConnection: sourceControl.createDisabledGitHubConnectionAdapter(),
    storage: createMemoryObjectStore(),
    analytics: createAnalyticsAdapter(),
  };
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !parts[1] || !parts[2]) {
    return false;
  }
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const actual = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
