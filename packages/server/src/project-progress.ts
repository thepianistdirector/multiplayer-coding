import { TASK_STATUSES, DomainError, type TaskStatus } from '@multiplayer/domain';
import type { Project, Task } from './models.js';
import type { ProjectMedia } from './project-media.js';
import type { TaskPublication } from './task-publication-types.js';
import { publicationHasProviderPass } from './task-publications.js';

/** Execution status counts over current, published task identities only. */
export interface TaskProgressCounts {
  total: number;
  done: number;
  active: number;
  blocked: number;
  /** CANCELLED or defensively detected supersession rows; excluded from total. */
  cancelled: number;
}
export interface ProjectProgressBaseline {
  projectId: string;
  taskCount: number;
  waveCount: number;
  confirmedAt: number;
}
/** Persistence-only provenance; never exposed in public progress reads. */
export interface ProjectProgressBaselineRecord extends ProjectProgressBaseline {
  confirmedBy: string | null;
  scope: { taskId: string; publicationId: string; waveId: string | null }[];
}
export interface ConfirmProjectProgressBaselineResult {
  baseline: ProjectProgressBaseline;
  created: boolean;
}
export interface ProjectProgress {
  project: Project;
  originalBaseline: ProjectProgressBaseline | null;
  progress: TaskProgressCounts;
  waves: { total: number; done: number };
}
export interface CurrentPublishedTaskState {
  taskId: string;
  status: TaskStatus | null;
}
export interface PublicationProgress {
  progress: TaskProgressCounts;
  unassignedProgress: TaskProgressCounts;
  waves: Map<string, TaskProgressCounts>;
}
export function emptyTaskProgress(): TaskProgressCounts {
  return { total: 0, done: 0, active: 0, blocked: 0, cancelled: 0 };
}
export function emptyPublicationProgress(): PublicationProgress {
  return {
    progress: emptyTaskProgress(),
    unassignedProgress: emptyTaskProgress(),
    waves: new Map(),
  };
}
export function addTaskProgress(target: TaskProgressCounts, source: TaskProgressCounts): void {
  for (const key of ['total', 'done', 'active', 'blocked', 'cancelled'] as const)
    target[key] += source[key];
}
export function progressTaskStatus(value: unknown): TaskStatus {
  if (!(TASK_STATUSES as readonly unknown[]).includes(value))
    throw new DomainError('INVALID_STATE', 'Invalid saved task status');
  return value as TaskStatus;
}
function countTask(target: TaskProgressCounts, task: Task): void {
  if (task.status === 'CANCELLED' || task.supersession != null) {
    target.cancelled++;
    return;
  }
  target.total++;
  if (task.status === 'DONE') target.done++;
  else if (task.status === 'BLOCKED') target.blocked++;
  else if (['CLAIMED', 'IN_PROGRESS', 'IN_REVIEW'].includes(task.status)) target.active++;
}
export function progressPublicationIsPublished(
  publication: TaskPublication,
  projectId: string,
): boolean {
  return (
    publication.projectId === projectId &&
    publication.request.snapshot.projectId === projectId &&
    publication.status === 'PUBLISHED' &&
    publication.publishedAt !== null &&
    publicationHasProviderPass(publication)
  );
}
export function filePublicationProgress(
  current: Map<string, { task: Task; waveId: string | null }> | undefined,
): PublicationProgress {
  const result = emptyPublicationProgress();
  for (const { task, waveId } of current?.values() ?? []) {
    countTask(result.progress, task);
    if (waveId === null) countTask(result.unassignedProgress, task);
    else {
      let wave = result.waves.get(waveId);
      if (!wave) {
        wave = emptyTaskProgress();
        result.waves.set(waveId, wave);
      }
      countTask(wave, task);
    }
  }
  return result;
}
/** One discovery card: anonymous progress and the cover image of a publicly discoverable project. */
export interface PublicProjectCard {
  progress: ProjectProgress;
  cover: ProjectMedia | null;
}
