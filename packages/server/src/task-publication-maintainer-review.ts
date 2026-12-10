import { DomainError } from '@multiplayer/domain';
import {
  applyPlanningPublicationFeedback,
  hashTaskPublicationSnapshot,
  parseTaskPublicationReviewOutput,
  TASK_PUBLICATION_REVIEW_INSTRUCTIONS,
  TASK_PUBLICATION_REVIEW_SCOPE,
  taskPublicationReviewSchema,
  type TaskPublicationReviewResult,
} from './task-publication-review.js';
import type { TaskPublication } from './task-publication-types.js';
import { requireReviewRetryAvailable } from './task-publications.js';

/**
 * Plan review run by the submitting maintainer's own agent (owner decision 2026-12-08): Tanduna hands the agent
 * the fixed review instructions, the frozen request and the output schema the paid reviewer gets, and records the
 * verdict the agent returns. Tanduna neither observes nor verifies that run; the evidence says so.
 */
export interface MaintainerAgentReviewEvidence {
  readonly kind: 'maintainer_agent';
  /** The model the maintainer's agent reports it ran, as reported. */
  readonly model: string;
  readonly reportedBy: string;
  readonly receivedAt: number;
}

export interface MaintainerReviewBrief {
  instructions: string;
  request: TaskPublication['request'] & { scope: typeof TASK_PUBLICATION_REVIEW_SCOPE };
  outputSchema: ReturnType<typeof taskPublicationReviewSchema>;
}

export interface SubmitMaintainerReviewInput {
  model: string;
  output: unknown;
}

export const MAINTAINER_REVIEW_MODEL_MAX = 120;

export function parseMaintainerReviewModel(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    Array.from(value).length > MAINTAINER_REVIEW_MODEL_MAX ||
    Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    throw new DomainError('INVALID_INPUT', `model must be the model name your agent ran, 1-${MAINTAINER_REVIEW_MODEL_MAX} characters`);
  return value.trim();
}

/**
 * Only the maintainer who submitted the plan reviews it with their agent, only while it awaits a verdict. A saved
 * verdict (PASSED or CHANGES_REQUESTED) is final for this frozen content; a running paid attempt blocks until expiry.
 */
export function requireMaintainerReviewOpen(record: TaskPublication, actorId: string, at: number, windowMs: number): void {
  if (record.createdBy !== actorId)
    throw new DomainError('FORBIDDEN', 'Only the maintainer who submitted this plan can record its review from their agent');
  if (record.status !== 'SUBMITTED') throw new DomainError('INVALID_STATE', 'This plan is not awaiting a review');
  if (record.review.status === 'PASSED' || record.review.status === 'CHANGES_REQUESTED')
    throw new DomainError('INVALID_STATE', 'This plan already has a review verdict. Submit a corrected plan to review again.');
  requireReviewRetryAvailable(record, at, windowMs);
}

/** The saved request must still hash to its recorded snapshot hash; a review never binds to an inconsistent record. */
export async function requireIntactPublicationRequest(record: TaskPublication): Promise<void> {
  if ((await hashTaskPublicationSnapshot(structuredClone(record.request.snapshot))) !== record.request.snapshotHash)
    throw new DomainError('INVALID_STATE', 'The saved plan does not match its recorded hash; it cannot be reviewed');
}

export function maintainerReviewBrief(record: TaskPublication): MaintainerReviewBrief {
  return {
    instructions: TASK_PUBLICATION_REVIEW_INSTRUCTIONS,
    request: { ...structuredClone(record.request), scope: TASK_PUBLICATION_REVIEW_SCOPE },
    outputSchema: taskPublicationReviewSchema(record.request),
  };
}

/** The terminal review built on the server from the agent's validated output; the binding and evidence are never taken from the caller. */
export function maintainerReviewResult(
  record: TaskPublication,
  actorId: string,
  model: string,
  output: unknown,
  at: number,
): TaskPublicationReviewResult {
  let parsed: ReturnType<typeof parseTaskPublicationReviewOutput>;
  try {
    parsed = parseTaskPublicationReviewOutput(output, record.request);
  } catch {
    throw new DomainError(
      'INVALID_INPUT',
      'The review output does not match the brief: return exactly the outputSchema object, echoing requestId, snapshotHash and scope, every task id in order in reviewedTaskIds, at least one limitation, and CHANGES_REQUESTED exactly when a finding is blocking.',
    );
  }
  const evidence: MaintainerAgentReviewEvidence = { kind: 'maintainer_agent', model, reportedBy: actorId, receivedAt: at };
  return applyPlanningPublicationFeedback(record.request, {
    requestId: record.request.requestId,
    snapshotHash: record.request.snapshotHash,
    scope: TASK_PUBLICATION_REVIEW_SCOPE,
    status: parsed.status,
    startedAt: at,
    summary: parsed.summary,
    limitations: parsed.limitations,
    findings: parsed.findings,
    evidence,
  });
}
