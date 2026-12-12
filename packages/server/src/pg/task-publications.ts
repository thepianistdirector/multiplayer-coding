import { DomainError, hashTaskRevision, type TaskRevisionFields } from '@multiplayer/domain';
import { planningError } from '../planning-errors.js';
import type { Project, Task } from '../models.js';
import { PUBLISHED_TEXT_ONLY, QUEST_STARTED, requirePublishedTextOnly } from '../task-publications.js';
import type { TaskPublication, TaskPublicationSummary, TaskPublicationWithdrawal } from '../task-publication-types.js';
import { asEpoch, projectOrgCapabilitiesPg } from './authz.js';
import type { PoolClient } from './client.js';
import { pagePublications } from './task-list-page.js';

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
      'A quest submitted in an earlier plan cannot be edited. Create a new quest with the revised text.',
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

export async function publicationSummaries(
  tx: PoolClient,
  projectId: string,
): Promise<Map<string, TaskPublicationSummary>> {
  return pagePublications(tx, projectId, null, true);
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
