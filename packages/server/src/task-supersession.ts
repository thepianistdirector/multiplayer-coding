import { assertCapability, canonicalize, capabilitiesForOrgRole, capabilitiesForProjectRole, DomainError, unionCapabilities } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Task, TaskModelRequirement } from './models.js';
import { TASK_EFFORT_LEVELS } from './models.js';
import { now } from './ids.js';
import { publicationEntry, publicationHasProviderPass, publicationStore } from './task-publications.js';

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
/** A closed, superseded or finished task takes no new pledge and starts no run from an offered one. */
export function requireTaskTakesPledges(task: Pick<Task, 'supersession' | 'status'>): void {
  if (task.supersession || task.status === 'DONE' || task.status === 'CANCELLED') throw new DomainError('INVALID_STATE', 'This quest is closed, superseded or finished; it takes no pledges.');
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
/** Unclaimed, open, and with no pledge, run, build-slot or manifest history: the shared rule for moving or closing. */
function requireUnstarted(app: MultiplayerApp, task: Task): void {
  if (app.db.pledges.some(row => row.taskId === task.id) || app.db.runs.some(row => row.taskId === task.id) || app.db.buildSlots.some(row => row.taskId === task.id) || app.db.manifests.some(row => row.manifest.taskId === task.id)) throw new DomainError('INVALID_STATE', 'Task has execution, pledge or build-slot history');
}

export async function supersedeLegacyTask(app: MultiplayerApp, actorId: string, slug: string, supplied: SupersedeLegacyTaskInput): Promise<Task> {
  const input = parseSupersedeLegacyTaskInput(supplied);
  const project = await app.getProjectBySlug(slug, actorId);
  await app.requireCap(actorId, project, 'task.create');
  // No awaited work after these current-state checks or before the final memory mutation.
  const current = app.db.projects.find(row => row.id === project.id && row.slug === slug);
  if (!current) throw new DomainError('NOT_FOUND', 'Project not found');
  if (current.visibility !== 'PUBLIC') throw new DomainError('INVALID_STATE', 'Planning supersession requires a public project');
  const member = app.db.projectMembers.find(row => row.projectId === current.id && row.userId === actorId);
  const org = app.db.organizationMembers.find(row => row.organizationId === current.organizationId && row.userId === actorId);
  assertCapability(unionCapabilities(member ? capabilitiesForProjectRole(member.role) : new Set(), org ? capabilitiesForOrgRole(org.role) : new Set()), 'task.create');
  const task = app.db.tasks.find(row => row.id === input.taskId && row.projectId === current.id);
  if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
  requireSupersessionExpected(task, input);
  if (task.supersession) return structuredClone(task);
  const entry = publicationEntry(app.db, task);
  const store = publicationStore(app.db);
  // An open legacy task, or an open quest of a published plan moving to a different published plan (#129 B).
  // Either way the task id may appear in no other frozen snapshot: a quest is never moved between plans by id.
  const legacy = entry.state === 'LEGACY_UNREVIEWED' && entry.publicationId === null;
  const published = entry.state === 'PUBLISHED' && entry.publicationId !== null && entry.publicationId !== input.replacementPublicationId;
  if ((!legacy && !published) || task.claim || !['BACKLOG', 'READY'].includes(task.status) || store.taskPublications.some(row => row.id !== entry.publicationId && row.request.snapshot.tasks.some(item => item.taskId === task.id))) throw new DomainError('INVALID_STATE', 'Only unclaimed, open legacy tasks or published quests can be superseded');
  requireUnstarted(app, task);
  const replacement = store.taskPublications.find(row => row.id === input.replacementPublicationId && row.projectId === current.id);
  const poll = replacement && app.db.proposals.find(row => row.id === replacement.proposalId && row.projectId === current.id);
  if (!replacement || replacement.status !== 'PUBLISHED' || replacement.publishedAt === null || !publicationHasProviderPass(replacement) || !poll || poll.status !== 'DECIDED_APPROVED' || poll.approvedOptionKey !== replacement.optionKey || replacement.request.snapshot.projectId !== current.id || replacement.request.snapshot.approval.proposalId !== poll.id || replacement.request.snapshot.approval.optionKey !== replacement.optionKey) throw new DomainError('INVALID_STATE', 'Choose an actually published replacement plan from this project');
  task.supersession = { replacementPublicationId: replacement.id, replacementProposalId: poll.id, replacementSnapshotHash: replacement.request.snapshotHash, replacementPlanTitle: replacement.request.snapshot.approval.title, previousStatus: input.expected.status, taskRevisionId: task.revisionId, taskRevisionHash: task.revisionHash, reason: input.reason, createdBy: actorId, createdAt: now() };
  task.status = 'CANCELLED';
  return structuredClone(task);
}

/** Close an open quest nobody claimed or started, without a replacement plan (#145). */
export async function closeQuest(app: MultiplayerApp, actorId: string, slug: string, supplied: CloseQuestInput): Promise<Task> {
  const input = parseCloseQuestInput(supplied);
  const project = await app.getProjectBySlug(slug, actorId);
  await app.requireCap(actorId, project, 'task.create');
  // No awaited work after these current-state checks or before the final memory mutation.
  const current = app.db.projects.find(row => row.id === project.id && row.slug === slug);
  if (!current) throw new DomainError('NOT_FOUND', 'Project not found');
  const member = app.db.projectMembers.find(row => row.projectId === current.id && row.userId === actorId);
  const org = app.db.organizationMembers.find(row => row.organizationId === current.organizationId && row.userId === actorId);
  assertCapability(unionCapabilities(member ? capabilitiesForProjectRole(member.role) : new Set(), org ? capabilitiesForOrgRole(org.role) : new Set()), 'task.create');
  const task = app.db.tasks.find(row => row.id === input.taskId && row.projectId === current.id);
  if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
  requireExpected(task, input.expected);
  if (task.supersession) {
    if (task.supersession.kind !== 'closed' || task.supersession.reason !== input.reason) throw new DomainError('CONFLICT', 'Task already has a different supersession record.');
    return structuredClone(task);
  }
  const entry = publicationEntry(app.db, task);
  const legacy = entry.state === 'LEGACY_UNREVIEWED' && entry.publicationId === null;
  const published = entry.state === 'PUBLISHED' && entry.publicationId !== null;
  if ((!legacy && !published) || task.claim || !['BACKLOG', 'READY'].includes(task.status)) throw new DomainError('INVALID_STATE', 'Only unclaimed, open published quests or legacy tasks can be closed');
  requireUnstarted(app, task);
  task.supersession = { kind: 'closed', previousStatus: input.expected.status, taskRevisionId: task.revisionId, taskRevisionHash: task.revisionHash, reason: input.reason, createdBy: actorId, createdAt: now() };
  task.status = 'CANCELLED';
  return structuredClone(task);
}
