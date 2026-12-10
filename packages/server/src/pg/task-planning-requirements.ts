import { getProjectRepositoryConnection } from './source-control.js';
import { planningConnectionIdentity } from '../task-planning-source-observer.js';
import { canonicalize } from '@multiplayer/domain';
import { planningError } from '../planning-errors.js';
import { createId } from '../ids.js';
import type { Task, TaskModelRequirement } from '../models.js';
import { requireCurrentTaskModelRequirement } from '../task-claims.js';
import {
  parseTaskPlanningRequirements,
  parseTaskPlanningSourceEvidence,
  type TaskPlanningRequirements,
} from '../task-planning-requirements.js';
import {
  PLANNING_CONNECTION_MISMATCH,
  PLANNING_EDIT_BOUNDARY,
  planningView,
  requirePlanningRevision,
} from '../task-planning-persistence.js';
import { requireNotSuperseded } from '../task-supersession.js';
import { loadProjectById, requireCapPg } from './authz.js';
import { mapTask } from './governance.js';
import { withActor, type PgContext, type PoolClient } from './client.js';
import { requireEditableTaskPublication } from './task-publications.js';
async function load(tx: PoolClient, actorId: string, taskId: string, lock = false): Promise<Task> {
  const result = await tx.query(`SELECT * FROM tasks WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [
    taskId,
  ]);
  if (!result.rows[0]) throw planningError('NOT_FOUND', 'Task not found', 'questId', 'tanduna.quests.list');
  const task = mapTask(result.rows[0]);
  await requireCapPg(tx, actorId, task.projectId, 'task.create');
  return task;
}
export async function getTaskPlanningRequirements(ctx: PgContext, actorId: string, taskId: string) {
  return withActor(ctx.pool, actorId, async (tx) => planningView(await load(tx, actorId, taskId)));
}
export async function setTaskPlanningRequirements(
  ctx: PgContext,
  actorId: string,
  taskId: string,
  supplied: TaskPlanningRequirements | null,
  expectedRevision: number,
  expectedModelRequirement?: TaskModelRequirement | null,
): Promise<Task> {
  const requirements = parseTaskPlanningRequirements(supplied);
  const initial = await getTaskPlanningRequirements(ctx, actorId, taskId);
  requirePlanningRevision(initial.task, expectedRevision);
  const project = await withActor(ctx.pool, actorId, (tx) =>
    loadProjectById(tx, initial.task.projectId),
  );
  const savedConnection = requirements?.repository?.connectionId
    ? await getProjectRepositoryConnection(ctx, project.slug, actorId)
    : null;
  if (
    requirements?.repository?.connectionId &&
    (!savedConnection || savedConnection.id !== requirements.repository.connectionId)
  )
    throw planningError('INVALID_INPUT', PLANNING_CONNECTION_MISMATCH, 'requirements.repository.connectionId', 'tanduna.projects.get');
  const sourceEvidence =
    requirements && ctx.adapters.taskPlanningEvidence
      ? parseTaskPlanningSourceEvidence(
          await ctx.adapters.taskPlanningEvidence.observe(
            initial.task.projectId,
            structuredClone(requirements),
            structuredClone(savedConnection),
          ),
        )
      : null;
  return withActor(ctx.pool, actorId, async (tx) => {
    const task = await load(tx, actorId, taskId, true);
    requirePlanningRevision(task, expectedRevision);
    requireCurrentTaskModelRequirement(task.modelRequirement ?? null, expectedModelRequirement);
    requireNotSuperseded(task);
    await requireEditableTaskPublication(tx, taskId);
    const eligibility = await tx.query<{ eligible: boolean }>(
      `SELECT
      EXISTS (SELECT 1 FROM task_publication_entries WHERE task_id=$1 AND state='DRAFT' AND publication_id IS NULL)
      AND NOT EXISTS (SELECT 1 FROM pledges WHERE task_id=$1)
      AND NOT EXISTS (SELECT 1 FROM runs WHERE task_id=$1)
      AND NOT EXISTS (SELECT 1 FROM build_slots WHERE task_id=$1)
      AND NOT EXISTS (SELECT 1 FROM manifests WHERE manifest->>'taskId'=$1) AS eligible`,
      [taskId],
    );
    if (!eligibility.rows[0]?.eligible || task.claim || !['READY', 'BACKLOG'].includes(task.status))
      throw planningError('INVALID_STATE', PLANNING_EDIT_BOUNDARY, 'questId', 'tanduna.quests.create');
    if (requirements?.repository?.connectionId) {
      const connection = await tx.query(
        'SELECT id FROM repositories WHERE id=$1 AND project_id=$2 AND provider IS NOT NULL AND provider_repository_id IS NOT NULL',
        [requirements.repository.connectionId, task.projectId],
      );
      if (!connection.rows.length)
        throw planningError('INVALID_INPUT', PLANNING_CONNECTION_MISMATCH, 'requirements.repository.connectionId', 'tanduna.projects.get');
    }
    const currentConnection = savedConnection
      ? await tx.query(
          `SELECT id, project_id, provider, installation_id, provider_repository_id, repository_node_id,
        owner_provider_id, owner_node_id, owner_login, name, full_name, html_url, default_branch, visibility
       FROM repositories WHERE id=$1 AND project_id=$2 FOR SHARE`,
          [savedConnection.id, task.projectId],
        )
      : null;
    const row = currentConnection?.rows[0];
    const currentIdentity = row
      ? [
          row.id,
          row.project_id,
          row.provider,
          Number(row.installation_id),
          row.provider_repository_id,
          row.repository_node_id,
          row.owner_provider_id,
          row.owner_node_id,
          row.owner_login,
          row.name,
          row.full_name,
          row.html_url,
          row.default_branch,
          row.visibility,
        ]
      : null;
    if (canonicalize(currentIdentity) !== canonicalize(planningConnectionIdentity(savedConnection)))
      throw planningError(
        'CONFLICT',
        'The connected repository changed while sources were read. Read the project again and retry.',
        'requirements.repository.connectionId',
        'tanduna.projects.get',
      );
    if (
      canonicalize(requirements) === canonicalize(task.planningRequirements ?? null) &&
      canonicalize(sourceEvidence) === canonicalize(task.planningSourceEvidence ?? null)
    )
      return task;
    const next = {
      ...task,
      planningRequirements: requirements,
      planningSourceEvidence: sourceEvidence,
      revision: task.revision + 1,
      revisionId: createId('trev'),
    };
    await tx.query(
      'UPDATE tasks SET planning_requirements=$2::jsonb, revision=$3, revision_id=$4, planning_source_evidence=$5::jsonb WHERE id=$1',
      [
        taskId,
        requirements === null ? null : JSON.stringify(requirements),
        next.revision,
        next.revisionId,
        sourceEvidence === null ? null : JSON.stringify(sourceEvidence),
      ],
    );
    return next;
  });
}
