import type {
  TaskPublicationReviewRequest,
  TaskPublicationReviewState,
} from './task-publication-review.js';

export type TaskPublicationEntryState = 'LEGACY_UNREVIEWED' | 'DRAFT' | 'SUBMITTED' | 'PUBLISHED';

export interface TaskPublicationEntry {
  taskId: string;
  projectId: string;
  state: TaskPublicationEntryState;
  publicationId: string | null;
}

export interface TaskPublication {
  id: string;
  projectId: string;
  proposalId: string;
  optionKey: string;
  status: 'SUBMITTED' | 'REVIEWED' | 'PUBLISHED' | 'REJECTED';
  request: TaskPublicationReviewRequest;
  review: TaskPublicationReviewState;
  reviewAttempt: TaskPublicationReviewAttempt | null;
  createdBy: string;
  createdAt: number;
  publishedAt: number | null;
}

export interface TaskPublicationReviewAttempt {
  id: string;
  startedAt: number;
  /** Persisted deadline: subsequent configuration changes do not move this attempt's expiry. */
  retryAfter: number;
}

export interface TaskPublicationReviewRecovery {
  /** Match the configured provider adapter timeout. Defaults to 30 seconds; maximum 5 minutes. */
  timeoutMs?: number;
  /** Extra time before retry; defaults to 5 seconds, maximum 1 minute. */
  graceMs?: number;
  /** Server clock; injectable for local fixtures, never supplied by an API client. */
  now?: () => number;
}

export interface TaskPublicationStore {
  taskPublications: TaskPublication[];
  taskPublicationEntries: TaskPublicationEntry[];
}

export interface SubmitTaskPublicationInput {
  proposalId: string;
  /** The exact option this task set implements, required even for a binary poll. */
  optionKey: string;
  /** Array order is the roadmap order. */
  taskIds: readonly string[];
  dependencies?: readonly { taskId: string; dependsOnTaskIds: readonly string[] }[];
}

export interface TaskPublicationSummary {
  state: TaskPublicationEntryState;
  publicationId: string | null;
  reviewStatus: TaskPublicationReviewState['status'] | null;
  reviewEvidenceKind: 'provider' | 'fixture' | null;
  snapshotHash: string | null;
  /** Null for legacy tasks and unsubmitted drafts. */
  roadmapPosition: number | null;
  dependsOnTaskIds: readonly string[];
}
