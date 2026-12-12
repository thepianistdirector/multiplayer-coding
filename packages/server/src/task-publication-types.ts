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
  status: 'SUBMITTED' | 'REVIEWED' | 'PUBLISHED' | 'REJECTED' | 'WITHDRAWN';
  request: TaskPublicationReviewRequest;
  review: TaskPublicationReviewState;
  reviewAttempt: TaskPublicationReviewAttempt | null;
  createdBy: string;
  createdAt: number;
  publishedAt: number | null;
  /** Set only on WITHDRAWN: who closed the submission, when, and why. */
  withdrawn?: TaskPublicationWithdrawal | null;
}

export interface TaskPublicationWithdrawal {
  by: string;
  at: number;
  reason: string;
}

export interface TaskPublicationReviewAttempt {
  id: string;
  startedAt: number;
  /** Persisted deadline: subsequent configuration changes do not move this attempt's expiry. */
  retryAfter: number;
}

export interface TaskPublicationSummary {
  /** Current placement. A key disambiguates local wave IDs across publications. */
  wave?: ({ id: string; key?: string; name: string; position: number } & import('./wave-dates.js').WaveDates) | null;
  /** Where live dependencies differ, keep the historical review separate. */
  reviewedDependsOnTaskIds?: readonly string[];
  planAdjusted?: boolean;
  editedAfterReview?: boolean;
  state: TaskPublicationEntryState;
  publicationId: string | null;
  reviewStatus: TaskPublicationReviewState['status'] | null;
  reviewEvidenceKind: 'provider' | 'maintainer_agent' | 'fixture' | null;
  snapshotHash: string | null;
  /** Null for legacy tasks and unsubmitted drafts. */
  roadmapPosition: number | null;
  dependsOnTaskIds: readonly string[];
}
