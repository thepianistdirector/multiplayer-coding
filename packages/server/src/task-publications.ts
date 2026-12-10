import { waveDates } from './wave-dates.js';
import { canonicalize, DomainError, type TaskRevisionFields } from '@multiplayer/domain';
import { planningError } from './planning-errors.js';
import { now } from './ids.js';
import type { Proposal, ProposalOption, Task } from './models.js';
import { hasProviderPassedTaskPublicationReview, type TaskPublicationReviewState, type TaskPublicationSnapshot, type TaskPublicationSnapshotV1 } from './task-publication-review.js';
import type { SubmitTaskPublicationInput, TaskPublication, TaskPublicationEntry, TaskPublicationReviewRecovery, TaskPublicationSummary } from './task-publication-types.js';

/** Called only by legacy hydration, never by an ordinary new-task read. */
export function legacyTaskPublicationEntries(
  tasks: readonly Pick<Task, 'id' | 'projectId'>[],
): TaskPublicationEntry[] {
  return tasks.map((task) => ({
    taskId: task.id,
    projectId: task.projectId,
    state: 'LEGACY_UNREVIEWED',
    publicationId: null,
  }));
}

/** A verdict the submitting maintainer's agent recorded is final for this frozen content; no other review replaces it. */
export function hasFinalSelfReview(publication: TaskPublication): boolean {
  const review = publication.review;
  return (review.status === 'PASSED' || review.status === 'CHANGES_REQUESTED') && review.evidence.kind === 'maintainer_agent';
}

export function publicationHasProviderPass(publication: TaskPublication): boolean {
  return (
    publication.review.status === 'PASSED' &&
    hasProviderPassedTaskPublicationReview(publication.request, publication.review)
  );
}

/** Anyone who can see the project may read this plan: its review actually passed and it was not withdrawn. */
export function publicationIsPublic(publication: TaskPublication): boolean {
  return publication.status !== 'WITHDRAWN' && publicationHasProviderPass(publication);
}

/** A withdrawn submission is history: it never takes votes, decisions or resubmission. */
export function requireNotWithdrawn(publication: TaskPublication): void {
  if (publication.status !== 'WITHDRAWN') return;
  const correctable = publication.review.status === 'CHANGES_REQUESTED';
  throw planningError(
    'INVALID_STATE',
    correctable
      ? 'This plan submission was withdrawn. Create a corrected draft from its review and submit that instead.'
      : 'This plan submission was withdrawn. Create a new poll and new tasks, then submit them.',
    'proposalId',
    correctable ? 'tanduna.task_publications.create_correction' : 'tanduna.proposals.create',
  );
}

export function taskPublicationSummary(
  entry: TaskPublicationEntry,
  publication?: TaskPublication,
): TaskPublicationSummary {
  const index =
    publication?.request.snapshot.tasks.findIndex((task) => task.taskId === entry.taskId) ?? -1;
  const snapshot = publication?.request.snapshot;
  const task = index < 0 ? null : snapshot?.tasks[index];
  const waveIndex = snapshot && snapshot.schemaVersion !== 1 && task && 'waveId' in task
    ? snapshot.waves.findIndex((wave) => wave.id === task.waveId) : -1;
  return {
    wave: snapshot && snapshot.schemaVersion !== 1 && waveIndex >= 0 ? { ...snapshot.waves[waveIndex]!, position: waveIndex + 1 } : null,
    state: entry.state,
    publicationId: entry.publicationId,
    reviewStatus: publication?.review.status ?? null,
    reviewEvidenceKind:
      publication &&
      (publication.review.status === 'PASSED' || publication.review.status === 'CHANGES_REQUESTED')
        ? publication.review.evidence.kind
        : null,
    snapshotHash: publication?.request.snapshotHash ?? null,
    roadmapPosition: index < 0 ? null : index + 1,
    dependsOnTaskIds:
      index < 0 ? [] : [...publication!.request.snapshot.tasks[index]!.dependsOnTaskIds],
  };
}

export const QUEST_STARTED = 'Claimed or started quests cannot be edited. Create a new quest instead.';
const PUBLISHED_TEXT_FIELDS = ['title', 'goal', 'body', 'acceptanceCriteria'] as const;

/** A published quest's edit may change only its text; repository, paths, commands and policies stay as reviewed. */
export function requirePublishedTextOnly(current: TaskRevisionFields, next: TaskRevisionFields): void {
  const rest = (fields: TaskRevisionFields) => {
    const copy: Record<string, unknown> = { ...fields };
    for (const key of PUBLISHED_TEXT_FIELDS) delete copy[key];
    return canonicalize(copy);
  };
  if (rest(current) !== rest(next))
    throw new DomainError('INVALID_STATE', 'A published quest can change only its title, goal, body and acceptance criteria. Create a new quest for other changes.');
}

export function buildPublicationSnapshot(
  projectId: string,
  proposal: Proposal,
  options: readonly ProposalOption[],
  tasks: readonly Task[],
  input: SubmitTaskPublicationInput,
  version: 1 | 2 | 3 = 3,
): TaskPublicationSnapshot {
  if (
    proposal.projectId !== projectId ||
    proposal.id !== input.proposalId ||
    typeof input.optionKey !== 'string'
  ) {
    throw planningError('INVALID_INPUT', 'Publication poll must belong to this project', 'proposalId', 'tanduna.proposals.list');
  }
  const option = options.find(
    (item) => item.proposalId === proposal.id && item.key === input.optionKey,
  );
  if (!option)
    throw planningError('INVALID_INPUT', `Option ${String(input.optionKey)} is not on this poll`, 'plan.optionKey', 'tanduna.proposals.get');
  if (
    !Array.isArray(input.taskIds) ||
    input.taskIds.length === 0 ||
    new Set(input.taskIds).size !== input.taskIds.length
  ) {
    throw planningError('INVALID_INPUT', 'Choose a nonempty ordered set of distinct tasks', 'plan.waves[].taskIds', 'tanduna.task_plans.save_draft');
  }
  const dependencyRows = input.dependencies ?? [];
  if (
    !Array.isArray(dependencyRows) ||
    new Set(dependencyRows.map((row) => row.taskId)).size !== dependencyRows.length ||
    dependencyRows.some(
      (row) =>
        !input.taskIds.includes(row.taskId) ||
        !Array.isArray(row.dependsOnTaskIds) ||
        row.dependsOnTaskIds.some((id: string) => !input.taskIds.includes(id)),
    )
  ) {
    throw planningError('INVALID_INPUT', 'Dependencies must refer to the selected task set', 'plan.dependencies', 'tanduna.task_plans.save_draft');
  }
  const snapshot: TaskPublicationSnapshotV1 = {
    schemaVersion: 1,
    projectId,
    approval: {
      proposalId: proposal.id,
      proposalRevision: proposal.revision,
      optionKey: option.key,
      title: proposal.title,
      // Include exact alternative wording, estimates, provenance, risks and policy in reviewed content.
      body: canonicalize({
        reviewStage: 'BEFORE_POLL_VOTING_AND_APPROVAL',
        proposalBody: proposal.body,
        selectedOption: option,
        pollPolicy: proposal.pollPolicy,
      }),
    },
    tasks: input.taskIds.map((taskId) => {
      const task = tasks.find((item) => item.id === taskId && item.projectId === projectId);
      if (!task) throw planningError('NOT_FOUND', `Task ${taskId} is not in this project`, 'plan.waves[].taskIds', 'tanduna.tasks.list');
      return {
        taskId: task.id,
        revisionId: task.revisionId,
        revision: task.revision,
        fields: task.fields,
        modelRequirement: task.modelRequirement,
        dependsOnTaskIds: [
          ...(dependencyRows.find((row) => row.taskId === taskId)?.dependsOnTaskIds ?? []),
        ],
      };
    }),
  };
  if (version === 1) return snapshot;
  if (version === 2 && input.waves === undefined) return snapshot;
  const waves = input.waves ?? [];
  const namedTaskIds = waves.flatMap((wave) => [...wave.taskIds]);
  const ordered = [...namedTaskIds, ...input.taskIds.filter((id) => !namedTaskIds.includes(id))];
  if (new Set(namedTaskIds).size !== namedTaskIds.length || namedTaskIds.some((id) => !input.taskIds.includes(id)) || canonicalize(ordered) !== canonicalize(input.taskIds)) {
    throw planningError('INVALID_INPUT', 'Wave assignments must match the selected task order', 'plan.waves', 'tanduna.task_plans.save_draft');
  }
  const named = { ...snapshot, schemaVersion: 2 as const,
    waves: waves.map((wave) => ({ id: wave.id, name: wave.name, ...waveDates(wave) })),
    tasks: snapshot.tasks.map((task) => ({ ...task, waveId: waves.find((wave) => wave.taskIds.includes(task.taskId))?.id ?? null })),
  };
  if (version === 2) return named;
  return { ...named, schemaVersion: 3, tasks: named.tasks.map(task => {
    const current = tasks.find(item => item.id === task.taskId)!;
    return { ...task, planningRequirements: structuredClone(current.planningRequirements ?? null), planningSourceEvidence: structuredClone(current.planningSourceEvidence ?? null) };
  }) };
}

export function publicationInput(publication: TaskPublication): SubmitTaskPublicationInput {
  return {
    ...(publication.request.snapshot.schemaVersion !== 1 ? {
      waves: publication.request.snapshot.waves.map((wave) => ({ ...wave,
        taskIds: publication.request.snapshot.tasks.filter((task) => 'waveId' in task && task.waveId === wave.id).map((task) => task.taskId),
      })),
    } : {}),
    proposalId: publication.proposalId,
    optionKey: publication.optionKey,
    taskIds: publication.request.snapshot.tasks.map((task) => task.taskId),
    dependencies: publication.request.snapshot.tasks.map((task) => ({
      taskId: task.taskId,
      dependsOnTaskIds: [...task.dependsOnTaskIds],
    })),
  };
}

/** Synchronous final comparison, usable immediately before an atomic state mutation. */
export function requireCurrentPublicationSnapshot(
  publication: TaskPublication,
  proposal: Proposal,
  options: readonly ProposalOption[],
  tasks: readonly Task[],
): void {
  const current = buildPublicationSnapshot(
    publication.projectId,
    proposal,
    options,
    tasks,
    publicationInput(publication),
    publication.request.snapshot.schemaVersion,
  );
  if (canonicalize(current) !== canonicalize(publication.request.snapshot)) {
    throw new DomainError(
      'CONFLICT',
      'The saved task plan or linked poll differs from the reviewed snapshot',
    );
  }
}

export function requirePublicationReviewBinding(
  publication: TaskPublication,
  review: TaskPublicationReviewState,
): void {
  if (
    review.requestId !== publication.request.requestId ||
    review.snapshotHash !== publication.request.snapshotHash ||
    review.scope !== 'TEXTUAL_PREPUBLICATION_REVIEW'
  ) {
    throw new DomainError('CONFLICT', 'Review result does not match this immutable publication');
  }
}

export function taskReviewRecovery(options: TaskPublicationReviewRecovery = {}) {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const graceMs = options.graceMs ?? 5_000;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 300_000 ||
    !Number.isSafeInteger(graceMs) ||
    graceMs < 0 ||
    graceMs > 60_000
  ) {
    throw new DomainError('INVALID_STATE', 'Invalid task review timeout or recovery grace');
  }
  return {
    timeoutMs,
    graceMs,
    clock: () => {
      const at = (options.now ?? now)();
      if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(at + timeoutMs + graceMs)) {
        throw new DomainError('INVALID_STATE', 'Invalid task review server clock');
      }
      return at;
    },
  };
}

export function requireReviewRetryAvailable(
  record: TaskPublication,
  at: number,
  windowMs: number,
): void {
  if (record.review.status !== 'RUNNING') return;
  const retryAfter = record.reviewAttempt?.retryAfter ?? record.review.startedAt + windowMs;
  if (at < retryAfter)
    throw new DomainError('CONFLICT', 'This task publication review is already running', {
      retryAfter,
    });
}

export function requireCurrentReviewAttempt(
  record: TaskPublication,
  attemptId: string,
  at: number,
): void {
  if (
    record.status !== 'SUBMITTED' ||
    record.review.status !== 'RUNNING' ||
    record.reviewAttempt?.id !== attemptId ||
    at >= record.reviewAttempt.retryAfter
  ) {
    throw new DomainError(
      'CONFLICT',
      'This review attempt expired or was replaced. Reload the current review.',
    );
  }
}
