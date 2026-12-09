import { DomainError, transitionTask } from '@multiplayer/domain';
import { TASK_EFFORT_LEVELS, type Task, type TaskModelRequirement } from './models.js';

/** Maintainer visibility of a draft does not open it for claiming. */
export function requireClaimablePublicationState(state: string | undefined): void {
  if (state !== 'PUBLISHED' && state !== 'LEGACY_UNREVIEWED') {
    throw new DomainError('INVALID_STATE', 'Task claims open after review and publication');
  }
}

/** A published quest opens for claiming once every prerequisite in its plan is DONE or CANCELLED. */
export function requireClosedPrerequisites(openPrerequisiteIds: readonly string[]): void {
  if (openPrerequisiteIds.length) {
    throw new DomainError('INVALID_STATE', `Finish this quest's prerequisites first: ${openPrerequisiteIds.join(', ')}`);
  }
}

function boundedText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new DomainError('INVALID_INPUT', `${field} must contain 1–${max} characters`);
  }
  return value.trim();
}

export function normalizeTaskNote(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== 'string' || value.trim().length > 280) {
    throw new DomainError('INVALID_INPUT', 'Task note must contain at most 280 characters');
  }
  return value.trim() || null;
}

export function normalizeTaskModelRequirement(value: unknown): TaskModelRequirement | null {
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value) || !value) {
    throw new DomainError('INVALID_INPUT', 'Invalid task model requirement');
  }
  const requirement = value as Record<string, unknown>;
  if (!Array.isArray(requirement.allowed) || requirement.allowed.length < 1 || requirement.allowed.length > 8) {
    throw new DomainError('INVALID_INPUT', 'Task model requirement must contain 1–8 options');
  }
  if (requirement.note !== null && typeof requirement.note !== 'string') {
    throw new DomainError('INVALID_INPUT', 'Task model requirement note must be text or null');
  }
  return {
    allowed: Array.from(requirement.allowed, (value: unknown) => {
      if (typeof value !== 'object' || Array.isArray(value) || !value) {
        throw new DomainError('INVALID_INPUT', 'Invalid task model option');
      }
      const option = value as Record<string, unknown>;
      const minEffort = option.minEffort;
      if (minEffort !== null && !TASK_EFFORT_LEVELS.some((level) => level === minEffort)) {
        throw new DomainError('INVALID_INPUT', 'Invalid task minimum effort');
      }
      return {
        provider: boundedText(option.provider, 'Provider', 40),
        model: boundedText(option.model, 'Model', 80),
        minEffort: minEffort as TaskModelRequirement['allowed'][number]['minEffort'],
      };
    }),
    note: normalizeTaskNote(requirement.note),
  };
}

export function applyTaskClaim(task: Task, userId: string, note: unknown, claimedAt: number): Task {
  if (task.status === 'CLAIMED' && task.claim?.userId === userId) return task;
  if (task.claim || (task.status !== 'BACKLOG' && task.status !== 'READY')) {
    throw new DomainError('INVALID_STATE', 'Task cannot be claimed in its current state');
  }
  const claim = { userId, claimedAt, note: normalizeTaskNote(note), previousStatus: task.status };
  task.status = transitionTask(task.status, 'CLAIMED');
  task.claim = claim;
  return task;
}

export function requireCurrentTaskModelRequirement(
  current: TaskModelRequirement | null,
  expected: TaskModelRequirement | null | undefined,
): void {
  if (expected === undefined) return;
  if (JSON.stringify(normalizeTaskModelRequirement(current)) !== JSON.stringify(normalizeTaskModelRequirement(expected))) {
    throw new DomainError('CONFLICT', 'Model instructions changed. Reload the task and try again.');
  }
}

export function applyTaskClaimRelease(task: Task): Task {
  if (task.status !== 'CLAIMED' || !task.claim) {
    throw new DomainError('INVALID_STATE', 'Task is not claimed');
  }
  task.status = transitionTask(task.status, task.claim.previousStatus);
  task.claim = null;
  return task;
}
