import { waveDates } from './wave-dates.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
  type TaskPublicationPersistence,
} from './task-publication-file-persistence.js';
import { canonicalize, DomainError, hashTaskRevision, type TaskRevisionFields } from '@multiplayer/domain';
import { planningError } from './planning-errors.js';
import type { MultiplayerApp } from './app.js';
import { createId, now } from './ids.js';
import type { AppDatabase, Project, Proposal, ProposalOption, Task } from './models.js';
import {
  applyPlanningPublicationFeedback,
  createTaskPublicationReviewAdapter,
  createTaskPublicationReviewRequest,
  hasProviderPassedTaskPublicationReview,
  type TaskPublicationReviewAdapter,
  type TaskPublicationReviewState,
  type TaskPublicationSnapshot,
  type TaskPublicationSnapshotV1,
} from './task-publication-review.js';
import type {
  SubmitTaskPublicationInput,
  TaskPublication,
  TaskPublicationEntry,
  TaskPublicationReviewRecovery,
  TaskPublicationStore,
  TaskPublicationSummary,
} from './task-publication-types.js';

export function publicationStore(db: AppDatabase): TaskPublicationStore {
  const store = db as AppDatabase & Partial<TaskPublicationStore>;
  store.taskPublicationDrafts ??= [];
  store.taskPublications ??= [];
  store.taskPublicationEntries ??= [];
  return store as AppDatabase & TaskPublicationStore;
}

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

export function registerDraftTask(db: AppDatabase, task: Task): void {
  const store = publicationStore(db);
  if (!store.taskPublicationEntries.some((entry) => entry.taskId === task.id)) {
    store.taskPublicationEntries.push({
      taskId: task.id,
      projectId: task.projectId,
      state: 'DRAFT',
      publicationId: null,
    });
  }
}

export function publicationEntry(db: AppDatabase, task: Task): TaskPublicationEntry {
  return (
    publicationStore(db).taskPublicationEntries.find((entry) => entry.taskId === task.id) ?? {
      taskId: task.id,
      projectId: task.projectId,
      state: 'DRAFT',
      publicationId: null,
    }
  );
}

export function publicationForProposal(
  db: AppDatabase,
  proposalId: string,
): TaskPublication | undefined {
  return publicationStore(db).taskPublications.find(
    (publication) => publication.proposalId === proposalId,
  );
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

/** Hash of the quest text frozen in its published plan's reviewed snapshot; null when the task is not published. */
export async function reviewedTaskHash(db: AppDatabase, task: Task): Promise<string | null> {
  const entry = publicationStore(db).taskPublicationEntries.find((item) => item.taskId === task.id);
  if (entry?.state !== 'PUBLISHED') return null;
  const publication = publicationStore(db).taskPublications.find((item) => item.id === entry.publicationId);
  const frozen = publication?.request.snapshot.tasks.find((item) => item.taskId === task.id);
  return frozen ? hashTaskRevision(frozen.fields) : null;
}

export function getTaskPublicationSummary(db: AppDatabase, task: Task): TaskPublicationSummary {
  const entry = publicationEntry(db, task);
  return taskPublicationSummary(
    entry,
    publicationStore(db).taskPublications.find((item) => item.id === entry.publicationId),
  );
}

/** Prerequisites from the task's published plan that are not yet DONE or CANCELLED. */
export function openPrerequisites(db: AppDatabase, task: Task): string[] {
  return getTaskPublicationSummary(db, task).dependsOnTaskIds.filter((id) => {
    const status = db.tasks.find((item) => item.id === id)?.status;
    return status !== 'DONE' && status !== 'CANCELLED';
  });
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

export function requireEditableTaskPublication(db: AppDatabase, taskId: string): void {
  const entry = publicationStore(db).taskPublicationEntries.find((item) => item.taskId === taskId);
  if (entry?.publicationId || entry?.state === 'SUBMITTED' || entry?.state === 'PUBLISHED') {
    throw planningError(
      'INVALID_STATE',
      'Submitted task content is immutable. Create a new task version and poll.',
      'taskId',
      'tanduna.tasks.create',
    );
  }
}

/** Text edits: an unclaimed, unstarted published quest may change; everything else follows requireEditableTaskPublication. */
/** Returns true when the task is a published quest (text-only edit allowed). */
export function requireEditableTaskText(db: AppDatabase, task: Task, next: TaskRevisionFields): boolean {
  const entry = publicationStore(db).taskPublicationEntries.find((item) => item.taskId === task.id);
  if (entry?.state !== 'PUBLISHED') {
    requireEditableTaskPublication(db, task.id);
    return false;
  }
  if (
    task.claim ||
    (task.status !== 'BACKLOG' && task.status !== 'READY') ||
    db.runs.some((run) => run.taskId === task.id) ||
    db.buildSlots.some((slot) => slot.taskId === task.id)
  )
    throw new DomainError('INVALID_STATE', QUEST_STARTED);
  requirePublishedTextOnly(task.fields, next);
  return true;
}

export function requireEditablePublicationProposal(db: AppDatabase, proposalId: string): void {
  if (publicationForProposal(db, proposalId)) {
    throw planningError(
      'INVALID_STATE',
      'This poll is bound to an immutable task publication. Create a new poll.',
      'proposalId',
      'tanduna.proposals.create',
    );
  }
}

export async function canReadTaskPublication(
  app: MultiplayerApp,
  project: Project,
  task: Task,
  viewerId: string | null,
): Promise<boolean> {
  const entry = publicationEntry(app.db, task);
  if (entry.state === 'LEGACY_UNREVIEWED' || entry.state === 'PUBLISHED') return true;
  return viewerId !== null && (await app.capabilitiesFor(viewerId, project)).has('task.create');
}

export async function requireTaskPublicationVisible(
  app: MultiplayerApp,
  project: Project,
  task: Task,
  viewerId: string | null,
): Promise<void> {
  if (!(await canReadTaskPublication(app, project, task, viewerId)))
    throw new DomainError('NOT_FOUND', 'Task not found');
}

export async function requireProposalPublicationVisible(
  app: MultiplayerApp,
  project: Project,
  proposal: Proposal,
  viewerId: string | null,
): Promise<void> {
  const publication = publicationForProposal(app.db, proposal.id);
  if (!publication || publicationIsPublic(publication)) return;
  if (viewerId !== null && (await app.capabilitiesFor(viewerId, project)).has('task.create'))
    return;
  throw new DomainError('NOT_FOUND', 'Proposal not found');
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

export async function submitTaskPublication(
  app: MultiplayerApp,
  userId: string,
  projectId: string,
  supplied: SubmitTaskPublicationInput,
  beforeCommit?: () => void,
): Promise<TaskPublication> {
  const input = structuredClone(supplied);
  const project = app.db.projects.find((item) => item.id === projectId);
  if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
  await app.requireCap(userId, project, 'task.create');
  const proposal = app.db.proposals.find(
    (item) => item.id === input.proposalId && item.projectId === projectId,
  );
  if (!proposal) throw new DomainError('NOT_FOUND', 'Proposal not found');
  const existing = publicationForProposal(app.db, proposal.id);
  if (existing) requireNotWithdrawn(existing);
  const snapshot = buildPublicationSnapshot(
    projectId,
    proposal,
    app.db.proposalOptions,
    app.db.tasks,
    input,
    existing?.request.snapshot.schemaVersion ?? 3,
  );
  if (existing) {
    if (canonicalize(snapshot) !== canonicalize(existing.request.snapshot))
      throw planningError(
        'CONFLICT',
        'This poll already has a different immutable task publication. Plan the changed set on a new poll.',
        'proposalId',
        'tanduna.proposals.create',
      );
    beforeCommit?.();
    return structuredClone(existing);
  }
  if (proposal.status !== 'DISCUSSION' || proposal.voteOpenedAt !== null)
    throw planningError('INVALID_STATE', 'Submit tasks before this poll opens for voting. Plan them on a new poll.', 'proposalId', 'tanduna.proposals.create');
  const request = await createTaskPublicationReviewRequest(createId('tpr'), snapshot);
  // Recheck after hashing: the file backend must not freeze stale concurrent edits.
  const record: TaskPublication = {
    id: createId('tpub'),
    projectId,
    proposalId: proposal.id,
    optionKey: input.optionKey,
    status: 'SUBMITTED',
    reviewAttempt: null,
    request,
    review: {
      requestId: request.requestId,
      snapshotHash: request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
      status: 'PENDING',
      reason: 'disabled',
    },
    createdBy: userId,
    createdAt: now(),
    publishedAt: null,
  };
  requireCurrentPublicationSnapshot(record, proposal, app.db.proposalOptions, app.db.tasks);
  if (
    publicationForProposal(app.db, proposal.id) ||
    proposal.status !== 'DISCUSSION' ||
    proposal.voteOpenedAt !== null
  )
    throw new DomainError('CONFLICT', 'The poll changed while submitting');
  const store = publicationStore(app.db);
  const entries = input.taskIds.map((id) => {
    const task = app.db.tasks.find((item) => item.id === id)!;
    const entry = publicationEntry(app.db, task);
    if (entry.state !== 'DRAFT' || entry.publicationId !== null || task.claim !== null)
      throw planningError('INVALID_STATE', 'Only unclaimed draft tasks can be submitted', 'plan.waves[].taskIds', 'tanduna.tasks.create');
    return entry;
  });
  beforeCommit?.();
  store.taskPublications.push(record);
  for (const entry of entries) {
    entry.state = 'SUBMITTED';
    entry.publicationId = record.id;
    if (!store.taskPublicationEntries.some((item) => item.taskId === entry.taskId))
      store.taskPublicationEntries.push(entry);
  }
  return structuredClone(record);
}

export async function getTaskPublication(
  app: MultiplayerApp,
  projectSlug: string,
  publicationId: string,
  viewerId: string | null,
): Promise<TaskPublication> {
  const project = await app.getPublicProject(projectSlug, viewerId);
  const record = publicationStore(app.db).taskPublications.find(
    (item) => item.id === publicationId && item.projectId === project.id,
  );
  if (!record) throw new DomainError('NOT_FOUND', 'Task publication not found');
  if (
    !publicationIsPublic(record) &&
    (viewerId === null || !(await app.capabilitiesFor(viewerId, project)).has('task.create'))
  )
    throw new DomainError('NOT_FOUND', 'Task publication not found');
  return structuredClone(record);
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

export async function reviewTaskPublication(
  app: MultiplayerApp,
  userId: string,
  publicationId: string,
  persist?: TaskPublicationPersistence,
  expectedReviewStatus?: 'FAILED',
): Promise<TaskPublication> {
  const record = publicationStore(app.db).taskPublications.find(
    (item) => item.id === publicationId,
  );
  const project = record && app.db.projects.find((item) => item.id === record.projectId);
  if (!record || !project) throw new DomainError('NOT_FOUND', 'Task publication not found');
  await app.requireCap(userId, project, 'task.create');
  const adapters = app.adapters as {
    taskPublicationReview?: TaskPublicationReviewAdapter;
    taskPublicationReviewRecovery?: TaskPublicationReviewRecovery;
  };
  const adapter = adapters.taskPublicationReview ?? createTaskPublicationReviewAdapter();
  const recovery = taskReviewRecovery(adapters.taskPublicationReviewRecovery);
  const writer = taskPublicationPersistence(app, persist);
  const binding = {
    requestId: record.request.requestId,
    snapshotHash: record.request.snapshotHash,
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const,
  };
  const stage = async (next: TaskPublication) => {
    const snapshot = structuredClone(app.db);
    const index = publicationStore(snapshot).taskPublications.findIndex(
      (item) => item.id === record.id,
    );
    if (index < 0) throw new DomainError('NOT_FOUND', 'Task publication not found');
    publicationStore(snapshot).taskPublications[index] = structuredClone(next);
    let committed = false;
    const commit = () => {
      if (committed) return;
      // This synchronous promotion occurs under the persistence-phase lock, after disk success.
      Object.assign(record, next);
      committed = true;
    };
    await writer(snapshot, commit);
    // In-memory/test writers may simply resolve. File hosts commit inside their file-write queue.
    commit();
  };
  const initial = await withTaskPublicationWrite(app, async () => {
    if (expectedReviewStatus && record.review.status !== expectedReviewStatus) {
      throw planningError('CONFLICT', 'The review changed. Read its current status before retrying.', 'publicationId', 'tanduna.task_publications.get');
    }
    if (record.status !== 'SUBMITTED' || hasFinalSelfReview(record)) return structuredClone(record);
    const startedAt = recovery.clock();
    requireReviewRetryAvailable(record, startedAt, recovery.timeoutMs + recovery.graceMs);
    const next = structuredClone(record);
    next.reviewAttempt =
      adapter.mode === 'disabled'
        ? null
        : {
            id: createId('tpra'),
            startedAt,
            retryAfter: startedAt + recovery.timeoutMs + recovery.graceMs,
          };
    next.review = next.reviewAttempt
      ? { ...binding, status: 'RUNNING', startedAt }
      : { ...binding, status: 'PENDING', reason: 'disabled' };
    await stage(next);
    return structuredClone(record);
  });
  if (initial.status !== 'SUBMITTED' || initial.reviewAttempt === null) return initial;
  const attempt = initial.reviewAttempt;
  requireCurrentReviewAttempt(record, attempt.id, recovery.clock());
  let lifecycleError: unknown;
  let result;
  try {
    result = await adapter.review(initial.request, {
      onRunning: async (state) => {
        try {
          requirePublicationReviewBinding(record, state);
          requireCurrentReviewAttempt(record, attempt.id, recovery.clock());
        } catch (error) {
          lifecycleError = error;
          throw error;
        }
      },
    });
  } catch {
    if (lifecycleError) throw lifecycleError;
    result = { ...binding, status: 'FAILED' as const, reason: 'provider' as const };
  }
  if (lifecycleError) throw lifecycleError;
  return withTaskPublicationWrite(app, async () => {
    requireCurrentReviewAttempt(record, attempt.id, recovery.clock());
    requirePublicationReviewBinding(record, result);
    const next = structuredClone(record);
    next.review = structuredClone(applyPlanningPublicationFeedback(record.request, result));
    next.status = publicationHasProviderPass(next) ? 'REVIEWED' : 'SUBMITTED';
    // The live record remains RUNNING while terminal evidence is written; poll gates stay closed.
    await stage(next);
    return structuredClone(record);
  });
}

export async function requirePublicationReadyForVote(
  app: MultiplayerApp,
  proposal: Proposal,
): Promise<void> {
  const record = publicationForProposal(app.db, proposal.id);
  if (!record) return;
  requireNotWithdrawn(record);
  if (!publicationHasProviderPass(record))
    throw new DomainError(
      'INVALID_STATE',
      'The linked task plan needs an actual passed review before voting. Review it (tanduna.task_publications.review_brief, then submit_review), then retry with the same proposal.',
    );
  requireCurrentPublicationSnapshot(record, proposal, app.db.proposalOptions, app.db.tasks);
}

export function decideTaskPublication(
  app: MultiplayerApp,
  proposal: Proposal,
  approved: boolean,
  optionKey?: string,
): void {
  const record = publicationForProposal(app.db, proposal.id);
  if (!record) return;
  requireNotWithdrawn(record);
  if (
    (record.status === 'PUBLISHED' && approved && optionKey === record.optionKey) ||
    (record.status === 'REJECTED' && !approved)
  )
    return;
  if (proposal.status !== 'VOTING')
    throw new DomainError('INVALID_STATE', 'The linked poll must be voting before a decision. Open its vote with tanduna.proposals.open_vote, then retry with the same proposal.');
  if (!publicationHasProviderPass(record))
    throw new DomainError('INVALID_STATE', 'The linked task plan needs an actual passed review before a decision. Review it (tanduna.task_publications.review_brief, then submit_review), then retry with the same proposal.');
  if (approved && optionKey !== record.optionKey)
    throw planningError(
      'INVALID_INPUT',
      `Approve option ${record.optionKey}, the poll option this task set was reviewed for`,
      'approvedOptionKey',
      'tanduna.task_publications.get',
    );
  requireCurrentPublicationSnapshot(record, proposal, app.db.proposalOptions, app.db.tasks);
  record.status = approved ? 'PUBLISHED' : 'REJECTED';
  record.publishedAt = approved ? now() : null;
  if (approved)
    for (const entry of publicationStore(app.db).taskPublicationEntries) {
      if (entry.publicationId === record.id) entry.state = 'PUBLISHED';
    }
}
