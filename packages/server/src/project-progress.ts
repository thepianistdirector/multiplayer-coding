import { TASK_STATUSES, DomainError, type TaskStatus } from '@multiplayer/domain';
import type { Project } from './models.js';
import type { PullActivity } from './gauntlet.js';
import type { ProjectMedia } from './project-media.js';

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
export interface ConfirmProjectProgressBaselineResult {
  baseline: ProjectProgressBaseline;
  created: boolean;
}
export type LinkedPulls = PullActivity & { quests: number };

export interface ProjectProgress {
  project: Project;
  /** PRs on currently visible published quests, independent of task completion. */
  linkedPulls?: LinkedPulls;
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
/** The latest thing that happened to one of a project's published quests. */
export interface ProjectActivity {
  /** A maintainer's completion records the date of the action. Only a merge record provides a GitHub merge time. */
  kind: 'added' | 'claimed' | 'review' | 'passed' | 'merged' | 'completed';
  taskId: string;
  questTitle: string;
  at: number;
}
/** One discovery card: anonymous progress, activity and the cover image of a publicly discoverable project. */
export interface PublicProjectCard {
  /** Count on the anonymous available quest list, independent of plan progress. */
  available: number;
  progress: ProjectProgress;
  cover: ProjectMedia | null;
  activity: ProjectActivity | null;
}
