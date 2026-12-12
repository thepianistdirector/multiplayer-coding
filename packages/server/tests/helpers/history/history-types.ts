import type { TaskPublicationReviewState } from '../../../src/task-publication-review.js';
export * from '../../../src/task-publication-types.js';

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
  waves?: readonly ({ id: string; name: string; taskIds: readonly string[] } & import('../../../src/wave-dates.js').WaveDates)[];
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
  waves: ({ id: string; name: string; taskIds: string[] } & import('../../../src/wave-dates.js').WaveDates)[];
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
