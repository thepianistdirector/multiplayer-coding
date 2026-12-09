import { planningConnectionIdentity } from './task-planning-source-observer.js';

/** Agents most often pass a repository name or URL here; say where the real ID is. */
export const PLANNING_CONNECTION_MISMATCH =
  'Choose a repository connected to this project: use repository.connectionId from tanduna.projects.get, not the repository name or URL.';
import { canonicalize } from '@multiplayer/domain';
import { planningError } from './planning-errors.js';
import type { MultiplayerApp } from './app.js';
import type { Task, TaskModelRequirement } from './models.js';
import { requireCurrentTaskModelRequirement } from './task-claims.js';
import { createId } from './ids.js';
import {
  parseTaskPlanningRequirements,
  parseTaskPlanningSourceEvidence,
  taskPlanningCompleteness,
  type TaskPlanningRequirements,
} from './task-planning-requirements.js';
import { publicationEntry, requireEditableTaskPublication } from './task-publications.js';
import { requireNotSuperseded } from './task-supersession.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';

export const PLANNING_EDIT_BOUNDARY =
  'Planning requirements can change only on unclaimed drafts without pledge, execution, manifest or build-slot history. Create a new draft task version.';
export function requirePlanningRevision(task: Task, expected: number): void {
  if (!Number.isSafeInteger(expected) || expected < 1)
    throw planningError('INVALID_INPUT', 'expectedRevision must be the task revision you read.', 'expectedRevision', 'tanduna.tasks.get_requirements');
  if (task.revision !== expected)
    throw planningError(
      'CONFLICT',
      `The task is at revision ${task.revision}, not ${expected}. Read it again before editing planning requirements.`,
      'expectedRevision',
      'tanduna.tasks.get_requirements',
    );
}
export function planningView(task: Task) {
  const copy = structuredClone(task);
  copy.planningRequirements ??= null;
  return {
    task: copy,
    completeness: taskPlanningCompleteness(copy.planningRequirements, {
      projectId: copy.projectId,
      fields: copy.fields,
      modelRequirement: copy.modelRequirement,
      ...(copy.planningSourceEvidence ? { sourceEvidence: copy.planningSourceEvidence } : {}),
    }),
  };
}
export async function getTaskPlanningRequirements(
  app: MultiplayerApp,
  actorId: string,
  taskId: string,
) {
  const task = app.db.tasks.find((row) => row.id === taskId);
  if (!task) throw planningError('NOT_FOUND', 'Task not found', 'taskId', 'tanduna.tasks.list');
  const project = app.db.projects.find((row) => row.id === task.projectId)!;
  await app.getScopedTask(project.slug, taskId, actorId);
  await app.requireCap(actorId, project, 'task.create');
  return planningView(task);
}
export async function setTaskPlanningRequirements(
  app: MultiplayerApp,
  actorId: string,
  taskId: string,
  supplied: TaskPlanningRequirements | null,
  expectedRevision: number,
  expectedModelRequirement?: TaskModelRequirement | null,
): Promise<Task> {
  const requirements = parseTaskPlanningRequirements(supplied);
  const initial = await getTaskPlanningRequirements(app, actorId, taskId);
  requirePlanningRevision(initial.task, expectedRevision);
  const connection = requirements?.repository?.connectionId
    ? (app.db.repositories.find(
        (row) =>
          row.id === requirements.repository!.connectionId &&
          row.projectId === initial.task.projectId &&
          Boolean(row.providerRepositoryId),
      ) ?? null)
    : null;
  if (requirements?.repository?.connectionId && !connection)
    throw planningError('INVALID_INPUT', PLANNING_CONNECTION_MISMATCH, 'requirements.repository.connectionId', 'tanduna.projects.get');
  const savedConnection = structuredClone(connection);
  const sourceEvidence =
    requirements && app.adapters.taskPlanningEvidence
      ? parseTaskPlanningSourceEvidence(
          await app.adapters.taskPlanningEvidence.observe(
            initial.task.projectId,
            structuredClone(requirements),
            structuredClone(savedConnection),
          ),
        )
      : null;
  return withTaskPublicationWrite(app, async () => {
    const task = app.db.tasks.find((row) => row.id === taskId);
    if (!task) throw planningError('NOT_FOUND', 'Task not found', 'taskId', 'tanduna.tasks.list');
    await app.requireCap(
      actorId,
      app.db.projects.find((row) => row.id === task.projectId)!,
      'task.create',
    );
    requirePlanningRevision(task, expectedRevision);
    requireCurrentTaskModelRequirement(task.modelRequirement ?? null, expectedModelRequirement);
    requireNotSuperseded(task);
    requireEditableTaskPublication(app.db, taskId);
    if (
      publicationEntry(app.db, task).state !== 'DRAFT' ||
      task.claim ||
      !['READY', 'BACKLOG'].includes(task.status) ||
      app.db.pledges.some((row) => row.taskId === taskId) ||
      app.db.runs.some((row) => row.taskId === taskId) ||
      app.db.buildSlots.some((row) => row.taskId === taskId) ||
      app.db.manifests.some((row) => row.manifest.taskId === taskId)
    )
      throw planningError('INVALID_STATE', PLANNING_EDIT_BOUNDARY, 'taskId', 'tanduna.tasks.create');
    if (
      requirements?.repository?.connectionId &&
      !app.db.repositories.some(
        (row) =>
          row.id === requirements.repository!.connectionId &&
          row.projectId === task.projectId &&
          Boolean(row.providerRepositoryId),
      )
    )
      throw planningError('INVALID_INPUT', PLANNING_CONNECTION_MISMATCH, 'requirements.repository.connectionId', 'tanduna.projects.get');
    const currentConnection = requirements?.repository?.connectionId
      ? (app.db.repositories.find(
          (row) =>
            row.id === requirements.repository!.connectionId && row.projectId === task.projectId,
        ) ?? null)
      : null;
    if (
      canonicalize(planningConnectionIdentity(currentConnection)) !==
      canonicalize(planningConnectionIdentity(savedConnection))
    )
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
      return structuredClone(task);
    const next = {
      ...structuredClone(task),
      planningRequirements: requirements,
      planningSourceEvidence: sourceEvidence,
      revision: task.revision + 1,
      revisionId: createId('trev'),
    };
    // Canonical runner fields/hash remain unchanged; these drafts have no execution authorization.
    const staged = {
      ...app.db,
      tasks: app.db.tasks.map((row) => (row.id === taskId ? next : row)),
    };
    await taskPublicationPersistence(app)(staged, () => {
      Object.assign(task, next);
    });
    return structuredClone(next);
  });
}
