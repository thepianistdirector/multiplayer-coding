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

export interface TaskPublicationReviewRecovery {
  /** Match the configured provider adapter timeout. Defaults to 30 seconds; maximum 5 minutes. */
  timeoutMs?: number;
  /** Extra time before retry; defaults to 5 seconds, maximum 1 minute. */
  graceMs?: number;
  /** Server clock; injectable for local fixtures, never supplied by an API client. */
  now?: () => number;
}

export interface SubmitTaskPublicationInput {
  proposalId: string;
  /** The exact option this task set implements, required even for a binary poll. */
  optionKey: string;
  /** Array order is the roadmap order. */
  taskIds: readonly string[];
  dependencies?: readonly { taskId: string; dependsOnTaskIds: readonly string[] }[];
  /** Present only for version2 plans; omitted preserves version1 exactly. */
  waves?: readonly ({ id: string; name: string; taskIds: readonly string[] } & import('./wave-dates.js').WaveDates)[];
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

/** Saved on a draft copied from a plan that came back with changes, which nothing makes any more. */
export interface TaskPublicationCorrectionSource {
  publicationId: string;
  proposalId: string;
  requestId: string;
  snapshotHash: string;
  reviewAttemptId: string | null;
  review: TaskPublicationReviewState & { status: 'CHANGES_REQUESTED' };
  createdBy: string;
  requestKey: string;
  requestedTitle: string;
  createdAt: number;
  taskIds: { sourceId: string; draftId: string }[];
  waveIds: { sourceId: string; draftId: string }[];
}

export interface TaskPublicationDraftPlan {
  correctionSource?: TaskPublicationCorrectionSource;
  optionKey: string | null;
  waves: ({ id: string; name: string; taskIds: string[] } & import('./wave-dates.js').WaveDates)[];
  unassignedTaskIds: string[];
  dependencies: { taskId: string; dependsOnTaskIds: string[] }[];
}
export interface TaskPublicationDraft {
  projectId: string;
  proposalId: string;
  revision: number;
  plan: TaskPublicationDraftPlan;
  updatedBy: string;
  updatedAt: number;
}
export interface SaveTaskPublicationDraftInput {
  proposalId: string;
  expectedRevision: number | null;
  plan: Omit<TaskPublicationDraftPlan, 'waves' | 'correctionSource'> & {
    /** Omit id for a newly authored wave; use the returned server id on subsequent saves. */
    waves: ({ id?: string; name: string; taskIds: string[] } & { startsOn?: string | null; endsOn?: string | null })[];
  };
}
export interface SubmitTaskPublicationDraftInput {
  proposalId: string;
  expectedDraftRevision: number;
}
