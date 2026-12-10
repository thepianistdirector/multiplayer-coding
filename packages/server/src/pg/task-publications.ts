import { canonicalize, DomainError, hashTaskRevision, type TaskRevisionFields } from '@multiplayer/domain';
import { planningError } from '../planning-errors.js';
import { createId, now } from '../ids.js';
import type { Project, Proposal, Task } from '../models.js';
import {
  buildPublicationSnapshot,
  hasFinalSelfReview,
  publicationHasProviderPass,
  publicationIsPublic,
  PUBLISHED_TEXT_ONLY,
  QUEST_STARTED,
  requirePublishedTextOnly,
  requireCurrentPublicationSnapshot,
  requireNotWithdrawn,
  requirePublicationReviewBinding,
  requireCurrentReviewAttempt,
  requireReviewRetryAvailable,
  taskReviewRecovery,
  taskPublicationSummary,
} from '../task-publications.js';
import {
  applyPlanningPublicationFeedback,
  createTaskPublicationReviewAdapter,
  createTaskPublicationReviewRequest,
  type TaskPublicationReviewAdapter,
} from '../task-publication-review.js';
import type {
  SubmitTaskPublicationInput,
  TaskPublication,
  TaskPublicationEntry,
  TaskPublicationReviewRecovery,
  TaskPublicationSummary,
  TaskPublicationWithdrawal,
} from '../task-publication-types.js';
import {
  asEpoch,
  loadVisibleProjectBySlug,
  projectOrgCapabilitiesPg,
  requireCapPg,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor } from './client.js';
import { mapProposal, mapProposalOption, mapTask } from './governance.js';

export function mapPublication(row: Record<string, unknown>): TaskPublication {
  const publication: TaskPublication = {
    id: String(row.id),
    projectId: String(row.project_id),
    proposalId: String(row.proposal_id),
    optionKey: String(row.option_key),
    status: row.status as TaskPublication['status'],
    request: row.request as TaskPublication['request'],
    review: row.review as TaskPublication['review'],
    reviewAttempt: (row.review_attempt ?? null) as TaskPublication['reviewAttempt'],
    createdBy: String(row.created_by),
    createdAt: asEpoch(row.created_at),
    publishedAt: row.published_at == null ? null : asEpoch(row.published_at),
  };
  if (row.withdrawn != null) publication.withdrawn = row.withdrawn as TaskPublicationWithdrawal;
  return publication;
}

function mapEntry(row: Record<string, unknown>): TaskPublicationEntry {
  return {
    taskId: String(row.task_id),
    projectId: String(row.project_id),
    state: row.state as TaskPublicationEntry['state'],
    publicationId: row.publication_id == null ? null : String(row.publication_id),
  };
}

export async function publicationForProposal(
  tx: PoolClient,
  proposalId: string,
  lock = false,
): Promise<TaskPublication | undefined> {
  const result = await tx.query(
    `SELECT * FROM task_publications WHERE proposal_id = $1${lock ? ' FOR UPDATE' : ''}`,
    [proposalId],
  );
  return result.rows[0] ? mapPublication(result.rows[0] as Record<string, unknown>) : undefined;
}

export async function loadPublication(tx: PoolClient, id: string, lock = false): Promise<TaskPublication> {
  const result = await tx.query(
    `SELECT * FROM task_publications WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Task publication not found');
  return mapPublication(result.rows[0] as Record<string, unknown>);
}

export async function requireEditableTaskPublication(
  tx: PoolClient,
  taskId: string,
): Promise<void> {
  const result = await tx.query(
    'SELECT publication_id, state FROM task_publication_entries WHERE task_id = $1',
    [taskId],
  );
  if (result.rows[0]?.publication_id != null)
    throw planningError(
      'INVALID_STATE',
      'Submitted task content is immutable. Create a new task version and poll.',
      'questId',
      'tanduna.quests.create',
    );
  // Published in one step: no plan behind it, and the database allows only text edits.
  if (result.rows[0]?.state === 'PUBLISHED')
    throw planningError('INVALID_STATE', PUBLISHED_TEXT_ONLY, 'questId', 'tanduna.quests.create');
}

/** Text edits: an unclaimed, unstarted published quest may change. Call with the task row locked FOR UPDATE. */
/** Returns true when the task is a published quest (text-only edit allowed). */
export async function requireEditableTaskText(tx: PoolClient, task: Task, next: TaskRevisionFields): Promise<boolean> {
  const result = await tx.query(
    `SELECT e.state,
       EXISTS (SELECT 1 FROM runs WHERE task_id = $1) OR EXISTS (SELECT 1 FROM build_slots WHERE task_id = $1) AS started
     FROM task_publication_entries e WHERE e.task_id = $1`,
    [task.id],
  );
  const row = result.rows[0] as { state: string; started: boolean } | undefined;
  if (row?.state !== 'PUBLISHED') {
    await requireEditableTaskPublication(tx, task.id);
    return false;
  }
  if (task.claim || (task.status !== 'BACKLOG' && task.status !== 'READY') || row.started)
    throw new DomainError('INVALID_STATE', QUEST_STARTED);
  requirePublishedTextOnly(task.fields, next);
  return true;
}

/** Hash of the quest text frozen in its published plan's reviewed snapshot; null when the task is not published. */
export async function reviewedTaskHash(tx: PoolClient, taskId: string): Promise<string | null> {
  const result = await tx.query(
    `SELECT d.item->'fields' AS fields
     FROM task_publication_entries e
     JOIN task_publications p ON p.id = e.publication_id AND p.project_id = e.project_id
     CROSS JOIN LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') AS d(item)
     WHERE e.task_id = $1 AND e.state = 'PUBLISHED' AND d.item->>'taskId' = $1`,
    [taskId],
  );
  return result.rows[0] ? hashTaskRevision(result.rows[0].fields as TaskRevisionFields) : null;
}

export async function requireEditablePublicationProposal(
  tx: PoolClient,
  proposalId: string,
): Promise<void> {
  const result = await tx.query(
    'SELECT 1 FROM task_publication_entries WHERE proposal_id = $1 LIMIT 1',
    [proposalId],
  );
  if (result.rowCount)
    throw planningError(
      'INVALID_STATE',
      'This poll is bound to an immutable task publication. Create a new poll.',
      'proposalId',
      'tanduna.proposals.create',
    );
}

export async function publicationSummaries(
  tx: PoolClient,
  projectId: string,
): Promise<Map<string, TaskPublicationSummary>> {
  const entries = await tx.query('SELECT * FROM task_publication_entries WHERE project_id = $1', [
    projectId,
  ]);
  const records = await tx.query('SELECT * FROM task_publications WHERE project_id = $1', [
    projectId,
  ]);
  const publications = (records.rows as Record<string, unknown>[]).map(mapPublication);
  return new Map(
    (entries.rows as Record<string, unknown>[]).map((row) => {
      const entry = mapEntry(row);
      return [
        entry.taskId,
        taskPublicationSummary(
          entry,
          publications.find((item) => item.id === entry.publicationId),
        ),
      ];
    }),
  );
}

export async function requireTaskPublicationVisible(
  tx: PoolClient,
  project: Project,
  task: Task,
  userId: string | null,
): Promise<void> {
  const result = await tx.query('SELECT state FROM task_publication_entries WHERE task_id = $1', [
    task.id,
  ]);
  if (['LEGACY_UNREVIEWED', 'PUBLISHED'].includes(String(result.rows[0]?.state))) return;
  if (userId !== null && (await projectOrgCapabilitiesPg(tx, userId, project)).has('task.create'))
    return;
  throw new DomainError('NOT_FOUND', 'Task not found');
}

export async function requireProposalPublicationVisible(
  tx: PoolClient,
  project: Project,
  proposalId: string,
  userId: string | null,
): Promise<void> {
  const pending = await tx.query(
    'SELECT 1 FROM task_publication_entries WHERE proposal_id = $1 AND NOT poll_visible LIMIT 1',
    [proposalId],
  );
  if (!pending.rowCount) return;
  if (userId !== null && (await projectOrgCapabilitiesPg(tx, userId, project)).has('task.create'))
    return;
  throw new DomainError('NOT_FOUND', 'Proposal not found');
}

async function currentContent(tx: PoolClient, publication: TaskPublication) {
  const pollRows = await tx.query('SELECT * FROM proposals WHERE id = $1', [
    publication.proposalId,
  ]);
  if (!pollRows.rows[0]) throw new DomainError('NOT_FOUND', 'Proposal not found');
  const proposal = mapProposal(pollRows.rows[0] as Record<string, unknown>);
  const optionRows = await tx.query(
    'SELECT * FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order, id',
    [proposal.id],
  );
  const taskRows = await tx.query(
    'SELECT * FROM tasks WHERE project_id = $1 AND id = ANY($2::text[]) ORDER BY id FOR UPDATE',
    [publication.projectId, publication.request.snapshot.tasks.map((task) => task.taskId)],
  );
  const options = (optionRows.rows as Record<string, unknown>[]).map(mapProposalOption);
  const tasks = (taskRows.rows as Record<string, unknown>[]).map(mapTask);
  requireCurrentPublicationSnapshot(publication, proposal, options, tasks);
  return proposal;
}

export async function submitTaskPublication(
  ctx: PgContext,
  userId: string,
  projectId: string,
  supplied: SubmitTaskPublicationInput,
  transaction?: PoolClient,
): Promise<TaskPublication> {
  const input = structuredClone(supplied);
  const perform = async (tx: PoolClient) => {
    await requireCapPg(tx, userId, projectId, 'task.create');
    const proposalRows = await tx.query(
      'SELECT * FROM proposals WHERE id = $1 AND project_id = $2 FOR UPDATE',
      [input.proposalId, projectId],
    );
    if (!proposalRows.rows[0]) throw new DomainError('NOT_FOUND', 'Proposal not found');
    const proposal = mapProposal(proposalRows.rows[0] as Record<string, unknown>);
    const options = await tx.query(
      'SELECT * FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order, id',
      [proposal.id],
    );
    const tasks = await tx.query(
      'SELECT * FROM tasks WHERE project_id = $1 AND id = ANY($2::text[]) ORDER BY id FOR UPDATE',
      [projectId, input.taskIds],
    );
    const selected = (tasks.rows as Record<string, unknown>[]).map(mapTask);
    const existing = await publicationForProposal(tx, proposal.id);
    if (existing) requireNotWithdrawn(existing);
    const snapshot = buildPublicationSnapshot(
      projectId,
      proposal,
      (options.rows as Record<string, unknown>[]).map(mapProposalOption),
      selected,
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
      return existing;
    }
    if (proposal.status !== 'DISCUSSION' || proposal.voteOpenedAt !== null)
      throw planningError('INVALID_STATE', 'Submit tasks before this poll opens for voting. Plan them on a new poll.', 'proposalId', 'tanduna.proposals.create');
    const entries = await tx.query(
      'SELECT * FROM task_publication_entries WHERE task_id = ANY($1::text[]) FOR UPDATE',
      [input.taskIds],
    );
    if (
      entries.rows.length !== input.taskIds.length ||
      entries.rows.some((entry) => entry.state !== 'DRAFT' || entry.publication_id != null) ||
      selected.some((task) => task.claim !== null)
    )
      throw planningError('INVALID_STATE', 'Only unclaimed draft tasks can be submitted', 'plan.waves[].taskIds', 'tanduna.quests.create');
    const request = await createTaskPublicationReviewRequest(createId('tpr'), snapshot);
    const publication: TaskPublication = {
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
    await tx.query(
      `INSERT INTO task_publications(id, project_id, proposal_id, option_key, status, request, review, created_by, created_at)
      VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9)`,
      [
        publication.id,
        projectId,
        proposal.id,
        publication.optionKey,
        publication.status,
        JSON.stringify(request),
        JSON.stringify(publication.review),
        userId,
        publication.createdAt,
      ],
    );
    await tx.query(
      "UPDATE task_publication_entries SET state = 'SUBMITTED', publication_id = $2, proposal_id = $3 WHERE task_id = ANY($1::text[])",
      [input.taskIds, publication.id, proposal.id],
    );
    return publication;
  };
  return transaction ? perform(transaction) : withActor(ctx.pool, userId, perform);
}

export async function getTaskPublication(
  ctx: PgContext,
  projectSlug: string,
  publicationId: string,
  viewerId: string | null,
): Promise<TaskPublication> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const record = await loadPublication(tx, publicationId);
    if (record.projectId !== project.id)
      throw new DomainError('NOT_FOUND', 'Task publication not found');
    if (
      !publicationIsPublic(record) &&
      (viewerId === null ||
        !(await projectOrgCapabilitiesPg(tx, viewerId, project)).has('task.create'))
    )
      throw new DomainError('NOT_FOUND', 'Task publication not found');
    return record;
  });
}

export async function reviewTaskPublication(
  ctx: PgContext,
  userId: string,
  publicationId: string,
  expectedReviewStatus?: 'FAILED',
): Promise<TaskPublication> {
  const adapters = ctx.adapters as {
    taskPublicationReview?: TaskPublicationReviewAdapter;
    taskPublicationReviewRecovery?: TaskPublicationReviewRecovery;
  };
  const adapter = adapters.taskPublicationReview ?? createTaskPublicationReviewAdapter();
  const recovery = taskReviewRecovery(adapters.taskPublicationReviewRecovery);
  const initial = await withActor(ctx.pool, userId, async (tx) => {
    const record = await loadPublication(tx, publicationId, true);
    await requireCapPg(tx, userId, record.projectId, 'task.create');
    if (expectedReviewStatus && record.review.status !== expectedReviewStatus) {
      throw planningError('CONFLICT', 'The review changed. Read its current status before retrying.', 'publicationId', 'tanduna.task_publications.get');
    }
    if (record.status !== 'SUBMITTED' || hasFinalSelfReview(record)) return record;
    const startedAt = recovery.clock();
    requireReviewRetryAvailable(record, startedAt, recovery.timeoutMs + recovery.graceMs);
    record.reviewAttempt =
      adapter.mode === 'disabled'
        ? null
        : {
            id: createId('tpra'),
            startedAt,
            retryAfter: startedAt + recovery.timeoutMs + recovery.graceMs,
          };
    const binding = {
      requestId: record.request.requestId,
      snapshotHash: record.request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const,
    };
    record.review = record.reviewAttempt
      ? { ...binding, status: 'RUNNING', startedAt }
      : { ...binding, status: 'PENDING', reason: 'disabled' };
    await tx.query(
      'UPDATE task_publications SET review = $2::jsonb, review_attempt = $3::jsonb WHERE id = $1',
      [
        record.id,
        JSON.stringify(record.review),
        record.reviewAttempt === null ? null : JSON.stringify(record.reviewAttempt),
      ],
    );
    return record;
  });
  if (initial.status !== 'SUBMITTED' || initial.reviewAttempt === null) return initial;
  const attempt = initial.reviewAttempt;
  let lifecycleError: unknown;
  let result: import('../task-publication-review.js').TaskPublicationReviewResult;
  try {
    result = await adapter.review(initial.request, {
      onRunning: async (state) => {
        try {
          await withActor(ctx.pool, userId, async (tx) => {
            const record = await loadPublication(tx, publicationId, true);
            await requireCapPg(tx, userId, record.projectId, 'task.create');
            requirePublicationReviewBinding(record, state);
            requireCurrentReviewAttempt(record, attempt.id, recovery.clock());
          });
        } catch (error) {
          lifecycleError = error;
          throw error;
        }
      },
    });
  } catch {
    if (lifecycleError) throw lifecycleError;
    result = {
      requestId: initial.request.requestId,
      snapshotHash: initial.request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const,
      status: 'FAILED' as const,
      reason: 'provider' as const,
    };
  }
  if (lifecycleError) throw lifecycleError;
  return withActor(ctx.pool, userId, async (tx) => {
    const record = await loadPublication(tx, publicationId, true);
    await requireCapPg(tx, userId, record.projectId, 'task.create');
    requireCurrentReviewAttempt(record, attempt.id, recovery.clock());
    requirePublicationReviewBinding(record, result);
    result = applyPlanningPublicationFeedback(record.request, result);
    record.review = result;
    record.status = publicationHasProviderPass(record) ? 'REVIEWED' : 'SUBMITTED';
    const saved = await tx.query(
      `UPDATE task_publications SET review = $2::jsonb, status = $3
      WHERE id = $1 AND review_attempt ->> 'id' = $4`,
      [record.id, JSON.stringify(result), record.status, attempt.id],
    );
    if (saved.rowCount !== 1) throw new DomainError('CONFLICT', 'This review attempt was replaced');
    if (record.status === 'REVIEWED')
      await tx.query(
        'UPDATE task_publication_entries SET poll_visible = true WHERE publication_id = $1',
        [record.id],
      );
    return record;
  });
}

/** Called inside the existing proposal row-lock transaction before vote state changes. */
export async function requirePublicationReadyForVote(
  tx: PoolClient,
  proposal: Proposal,
): Promise<void> {
  const record = await publicationForProposal(tx, proposal.id);
  if (!record) return;
  requireNotWithdrawn(record);
  if (!publicationHasProviderPass(record))
    throw new DomainError(
      'INVALID_STATE',
      'The linked task plan needs an actual passed review before voting. Review it (tanduna.task_publications.review_brief, then submit_review), then retry with the same proposal.',
    );
  await currentContent(tx, record);
}

/** Called inside the existing proposal row-lock transaction; poll and task visibility commit together. */
export async function decideTaskPublication(
  tx: PoolClient,
  proposal: Proposal,
  approved: boolean,
  optionKey?: string,
): Promise<void> {
  const record = await publicationForProposal(tx, proposal.id, true);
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
  await currentContent(tx, record);
  await tx.query('UPDATE task_publications SET status = $2, published_at = $3 WHERE id = $1', [
    record.id,
    approved ? 'PUBLISHED' : 'REJECTED',
    approved ? now() : null,
  ]);
  if (approved)
    await tx.query(
      "UPDATE task_publication_entries SET state = 'PUBLISHED' WHERE publication_id = $1",
      [record.id],
    );
}
