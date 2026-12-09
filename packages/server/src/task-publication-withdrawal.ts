import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import { now } from './ids.js';
import { publicationStore } from './task-publications.js';
import type { TaskPublication, WithdrawTaskPublicationInput } from './task-publication-types.js';

export function parseWithdrawTaskPublicationInput(value: unknown): WithdrawTaskPublicationInput {
  const input = (value ?? {}) as Partial<WithdrawTaskPublicationInput>;
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (typeof input.publicationId !== 'string' || !input.publicationId || input.publicationId.length > 160)
    throw new DomainError('INVALID_INPUT', 'Provide the task publication id');
  if (!reason || reason.length > 500 || reason.includes('\0'))
    throw new DomainError('INVALID_INPUT', 'Give a reason of 1 to 500 characters');
  return { publicationId: input.publicationId, reason };
}

/** A submission whose review requested changes or failed, or a plan its poll rejected, can be closed as history. */
export function canWithdrawTaskPublication(publication: Pick<TaskPublication, 'status' | 'review'>): boolean {
  return (
    (publication.status === 'SUBMITTED' &&
      (publication.review.status === 'CHANGES_REQUESTED' || publication.review.status === 'FAILED')) ||
    publication.status === 'REJECTED'
  );
}

export function requireWithdrawalReplay(publication: TaskPublication, reason: string): TaskPublication {
  if (publication.withdrawn?.reason !== reason)
    throw new DomainError('CONFLICT', 'This submission was already withdrawn with another reason');
  return structuredClone(publication);
}

const notWithdrawable = () =>
  new DomainError(
    'INVALID_STATE',
    'Only a submission whose review requested changes or failed, or a rejected plan, can be withdrawn',
  );
const inconsistent = () => new DomainError('INVALID_STATE', 'Task publication binding is inconsistent');

/** Callers hold the task-publication write lock; there is no await after the checks. */
export async function withdrawTaskPublication(
  app: MultiplayerApp,
  actorId: string,
  slug: string,
  supplied: WithdrawTaskPublicationInput,
): Promise<TaskPublication> {
  const input = parseWithdrawTaskPublicationInput(supplied);
  const project = await app.getProjectBySlug(slug, actorId);
  await app.requireCap(actorId, project, 'task.create');
  const store = publicationStore(app.db);
  const record = store.taskPublications.find(
    (item) => item.id === input.publicationId && item.projectId === project.id,
  );
  if (!record) throw new DomainError('NOT_FOUND', 'Task publication not found');
  if (record.status === 'WITHDRAWN') return requireWithdrawalReplay(record, input.reason);
  if (!canWithdrawTaskPublication(record)) throw notWithdrawable();
  const poll = app.db.proposals.find(
    (item) => item.id === record.proposalId && item.projectId === project.id,
  );
  if (!poll) throw inconsistent();
  const entries = store.taskPublicationEntries.filter((entry) => entry.publicationId === record.id);
  const bound = entries.map((entry) => entry.taskId).sort();
  const frozen = record.request.snapshot.tasks.map((task) => task.taskId).sort();
  if (bound.length !== frozen.length || bound.some((id, index) => id !== frozen[index])) throw inconsistent();
  const tasks = entries.map((entry) => {
    const task = app.db.tasks.find((item) => item.id === entry.taskId);
    if (entry.projectId !== project.id || !task || task.projectId !== project.id) throw inconsistent();
    return task;
  });
  if (['DRAFT', 'DISCUSSION', 'VOTING', 'DEFERRED'].includes(poll.status)) poll.status = 'CANCELLED';
  for (const task of tasks) if (task.status !== 'DONE' && task.status !== 'CANCELLED') task.status = 'CANCELLED';
  record.status = 'WITHDRAWN';
  record.withdrawn = { by: actorId, at: now(), reason: input.reason };
  return structuredClone(record);
}
