
/** Agents most often pass a repository name or URL here; say where the real ID is. */
export const PLANNING_CONNECTION_MISMATCH =
  'Choose a repository connected to this project: use repository.connectionId from tanduna.projects.get, not the repository name or URL.';
import { planningError } from './planning-errors.js';
import type { Task } from './models.js';
import { taskPlanningCompleteness } from './task-planning-requirements.js';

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
