import { type TaskPlanningRequirements, type TaskPlanningSourceEvidence } from './task-planning-requirements.js';
import { type TaskRevisionFields } from '@multiplayer/domain';
import type { TaskModelRequirement } from './models.js';

type Immutable<T> = T extends object ? { readonly [K in keyof T]: Immutable<T[K]> } : T;

/** Product publication identity; this is not an execution manifest or a runner permission. */
export interface TaskPublicationSnapshotV1 {
  schemaVersion: 1;
  projectId: string;
  approval: {
    proposalId: string;
    proposalRevision: number;
    optionKey: string | null;
    title: string;
    body: string;
  };
  /** Array order is the published roadmap order. Dependencies reference tasks in this snapshot. */
  tasks: {
    taskId: string;
    revisionId: string;
    revision: number;
    fields: TaskRevisionFields;
    modelRequirement: TaskModelRequirement | null;
    dependsOnTaskIds: string[];
  }[];
}

export interface TaskPublicationSnapshotV2 extends Omit<TaskPublicationSnapshotV1, 'schemaVersion' | 'tasks'> {
  schemaVersion: 2;
  /** Optional startsOn/endsOn (TD-107) are present only when saved; older snapshots have neither. */
  waves: ({ id: string; name: string } & import('./wave-dates.js').WaveDates)[];
  tasks: (TaskPublicationSnapshotV1['tasks'][number] & { waveId: string | null })[];
}
export interface TaskPublicationSnapshotV3 extends Omit<TaskPublicationSnapshotV2, 'schemaVersion' | 'tasks'> {
  schemaVersion: 3;
  tasks: (TaskPublicationSnapshotV2['tasks'][number] & {
    planningRequirements: TaskPlanningRequirements | null;
    planningSourceEvidence: TaskPlanningSourceEvidence | null;
  })[];
}
export type TaskPublicationSnapshot = TaskPublicationSnapshotV1 | TaskPublicationSnapshotV2 | TaskPublicationSnapshotV3;

export interface TaskPublicationReviewRequest {
  readonly requestId: string;
  readonly snapshotHash: string;
  readonly snapshot: Immutable<TaskPublicationSnapshot>;
}

export const TASK_PUBLICATION_REVIEW_SCOPE = 'TEXTUAL_PREPUBLICATION_REVIEW' as const;

interface ReviewBinding {
  readonly requestId: string;
  readonly snapshotHash: string;
  readonly scope: typeof TASK_PUBLICATION_REVIEW_SCOPE;
}

export interface TaskPublicationReviewFinding {
  readonly taskId: string | null;
  readonly category: 'clarity' | 'acceptance' | 'scope' | 'dependencies' | 'model_requirements';
  readonly severity: 'blocking' | 'advisory';
  readonly detail: string;
}

export type TaskPublicationReviewEvidence =
  | TaskPublicationResponsesEvidence
  | CodexTaskReviewEvidence
  | AnthropicTaskReviewEvidence
  | MaintainerAgentReviewEvidence;

/** Saved when a maintainer's own agent could review a plan. Tanduna never observed or verified that run. */
export interface MaintainerAgentReviewEvidence {
  readonly kind: 'maintainer_agent';
  /** The model the maintainer's agent reported it ran. */
  readonly model: string;
  readonly reportedBy: string;
  readonly receivedAt: number;
}

/** Saved by the Codex CLI reviewer, which no longer runs. Stored records keep this shape. */
export interface CodexTaskReviewEvidence {
  readonly kind: 'provider' | 'fixture';
  readonly source: 'codex_cli';
  readonly reviewer: 'TANDUNA_CODEX_PROCESS';
  readonly requestedModel: string;
  readonly requestedEffort: 'low' | 'high';
  /** Historical records omit this; new invocations explicitly request normal speed. */
  readonly requestedServiceTier?: 'default';
  /** codex exec JSONL does not report the model that actually served the request. */
  readonly observedModel: null;
  readonly runId: string;
  readonly cliVersion: string;
  readonly startedAt: number;
  readonly receivedAt: number;
  readonly startupNotices: readonly string[];
  readonly outputText: string;
  readonly outputSha256: string;
  readonly usage: {
    readonly inputTokens: number;
    readonly cachedInputTokens: number;
    readonly outputTokens: number;
  };
}

/** Saved by the Claude API reviewer, which no longer runs. Stored records keep this shape. */
export interface AnthropicTaskReviewEvidence {
  /** An injected transport always produces fixture evidence, even if it returns a passing verdict. */
  readonly kind: 'provider' | 'fixture';
  readonly source: 'anthropic_messages';
  readonly responseId: string;
  readonly requestedModel: string;
  /** The model the response reports. */
  readonly model: string;
  readonly requestedEffort: 'low' | 'medium' | 'high';
  readonly startedAt: number;
  readonly receivedAt: number;
  readonly usage: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cacheReadInputTokens: number;
    readonly cacheCreationInputTokens: number;
  };
  /** Estimated from usage at the configured prices; the provider bill is the authority. */
  readonly estimatedCostMicroUsd: number;
}

export interface TaskPublicationResponsesEvidence {
  /** An injected transport always produces fixture evidence, even if it returns a passing verdict. */
  readonly kind: 'provider' | 'fixture';
  readonly responseId: string;
  readonly requestedModel: string;
  readonly model: string;
  readonly providerCreatedAtSeconds: number;
  readonly receivedAt: number;
  readonly usage: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly totalTokens: number;
  } | null;
}

export type TaskPublicationReviewFailure =
  | 'configuration'
  | 'input'
  | 'lifecycle'
  | 'network'
  | 'provider'
  | 'timeout'
  | 'cancelled'
  | 'incomplete'
  | 'declined'
  | 'invalid_output'
  /** The monthly provider budget has no room for another review; no provider call was made. */
  | 'monthly_budget';

export type TaskPublicationReviewState = ReviewBinding &
  (
    | { readonly status: 'PENDING'; readonly reason: 'disabled' }
    | { readonly status: 'RUNNING'; readonly startedAt: number }
    | {
        readonly status: 'PASSED' | 'CHANGES_REQUESTED';
        readonly startedAt: number;
        readonly summary: string;
        readonly limitations: readonly string[];
        readonly findings: readonly TaskPublicationReviewFinding[];
        readonly evidence: TaskPublicationReviewEvidence;
      }
    | {
        readonly status: 'FAILED';
        readonly reason: TaskPublicationReviewFailure;
        readonly httpStatus?: number;
      }
  );

export type TaskPublicationReviewResult = Exclude<
  TaskPublicationReviewState,
  { status: 'RUNNING' }
>;
