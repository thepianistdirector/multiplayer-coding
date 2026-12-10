import { canonicalize, DomainError } from '@multiplayer/domain';
import type { Task, TaskModelRequirement } from './models.js';
import { TASK_EFFORT_LEVELS } from './models.js';

/** Planning closure only; this record is not execution, completion or review evidence for the old task. */
export type TaskSupersession = TaskReplacement | TaskClosure;
/** The quest moved to a newer published plan (#129 B). Stored records carry no `kind`. */
export interface TaskReplacement {
  kind?: undefined;
  replacementPublicationId: string;
  replacementProposalId: string;
  replacementSnapshotHash: string;
  replacementPlanTitle: string;
  previousStatus: 'BACKLOG' | 'READY';
  taskRevisionId: string;
  taskRevisionHash: string;
  reason: string;
  createdBy: string;
  createdAt: number;
}
/** A maintainer closed the open quest without a replacement (#145): never completion or Record evidence. */
export interface TaskClosure {
  kind: 'closed';
  previousStatus: 'BACKLOG' | 'READY';
  taskRevisionId: string;
  taskRevisionHash: string;
  reason: string;
  createdBy: string;
  createdAt: number;
}
export interface CloseQuestInput {
  taskId: string;
  expected: SupersedeLegacyTaskInput['expected'];
  reason: string;
}
export interface SupersedeLegacyTaskInput {
  taskId: string;
  expected: {
    revisionId: string;
    revisionHash: string;
    status: 'BACKLOG' | 'READY';
    modelRequirement: TaskModelRequirement | null;
  };
  replacementPublicationId: string;
  reason: string;
}
export const TASK_SUPERSESSION_LIMITS = { reasonCodepoints: 2000, idCodepoints: 160 } as const;
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw new DomainError('INVALID_INPUT', 'Invalid task supersession fields');
  return value as Record<string, unknown>;
}
function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || Array.from(value).length > limit || Array.from(value).some(char => char === '\0' || (char.length === 1 && char.charCodeAt(0) >= 0xd800 && char.charCodeAt(0) <= 0xdfff))) throw new DomainError('INVALID_INPUT', 'Invalid task supersession text');
  return value;
}
function parseExpected(value: unknown): SupersedeLegacyTaskInput['expected'] {
  const expected = object(value, ['revisionId', 'revisionHash', 'status', 'modelRequirement']);
  if (expected.status !== 'BACKLOG' && expected.status !== 'READY') throw new DomainError('INVALID_INPUT', 'Expected an open legacy task');
  if (expected.modelRequirement !== null) {
    const requirement = object(expected.modelRequirement, ['allowed', 'note']);
    if (!Array.isArray(requirement.allowed) || (requirement.note !== null && typeof requirement.note !== 'string')) throw new DomainError('INVALID_INPUT', 'Invalid expected model requirement');
    for (const item of requirement.allowed) {
      const option = object(item, ['provider', 'model', 'minEffort']);
      if (typeof option.provider !== 'string' || typeof option.model !== 'string' || (option.minEffort !== null && !TASK_EFFORT_LEVELS.includes(option.minEffort as never))) throw new DomainError('INVALID_INPUT', 'Invalid expected model option');
    }
  }
  return { revisionId: text(expected.revisionId, 160), revisionHash: text(expected.revisionHash, 160), status: expected.status, modelRequirement: expected.modelRequirement as TaskModelRequirement | null };
}
export function parseSupersedeLegacyTaskInput(value: unknown): SupersedeLegacyTaskInput {
  const input = object(value, ['taskId', 'expected', 'replacementPublicationId', 'reason']);
  return structuredClone({ taskId: text(input.taskId, 160), expected: parseExpected(input.expected), replacementPublicationId: text(input.replacementPublicationId, 160), reason: text(input.reason, 2000) });
}
export function parseCloseQuestInput(value: unknown): CloseQuestInput {
  const input = object(value, ['taskId', 'expected', 'reason']);
  return structuredClone({ taskId: text(input.taskId, 160), expected: parseExpected(input.expected), reason: text(input.reason, 2000) });
}
export function requireNotSuperseded(task: Pick<Task, 'supersession'>): void {
  if (task.supersession) throw new DomainError('INVALID_STATE', 'Superseded task instructions are preserved. Create a new task instead.');
}
function requireExpected(task: Task, expected: SupersedeLegacyTaskInput['expected']): void {
  const originalStatus = task.supersession?.previousStatus ?? task.status;
  if (task.revisionId !== expected.revisionId || task.revisionHash !== expected.revisionHash || originalStatus !== expected.status || canonicalize(task.modelRequirement) !== canonicalize(expected.modelRequirement)) throw new DomainError('CONFLICT', 'Task changed. Reload its saved revision and model instructions.');
}
export function requireSupersessionExpected(task: Task, input: SupersedeLegacyTaskInput): void {
  requireExpected(task, input.expected);
  if (task.supersession && (task.supersession.kind === 'closed' || task.supersession.replacementPublicationId !== input.replacementPublicationId || task.supersession.reason !== input.reason)) throw new DomainError('CONFLICT', 'Task already has a different supersession record.');
}
