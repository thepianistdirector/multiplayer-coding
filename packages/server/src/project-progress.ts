import { TASK_STATUSES, DomainError, isDiscoverablePublicly, type TaskStatus } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import { now } from './ids.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';
import type { Project, Task } from './models.js';
import type { ProjectMedia } from './project-media.js';
import type { TaskPublication } from './task-publication-types.js';
import { publicationHasProviderPass, publicationStore } from './task-publications.js';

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
/** Match tasks SELECT's content boundary, which is narrower than project-row visibility. */
function canReadTaskRows(app: MultiplayerApp, project: Project, viewerId: string | null): boolean {
  return (
    (project.visibility === 'PUBLIC' && project.status !== 'DRAFT') ||
    app.db.projectMembers.some(
      (member) => member.projectId === project.id && member.userId === viewerId,
    )
  );
}
export function fileCurrentPublishedTasks(
  app: MultiplayerApp,
  project: Project,
  viewerId: string | null,
  publications: readonly TaskPublication[],
): Map<string, Map<string, { task: Task; waveId: string | null }>> {
  const result = new Map<string, Map<string, { task: Task; waveId: string | null }>>();
  if (!canReadTaskRows(app, project, viewerId)) return result;
  const tasks = new Map(
    app.db.tasks.filter((task) => task.projectId === project.id).map((task) => [task.id, task]),
  );
  const entries = new Map<string, (typeof app.db.taskPublicationEntries)[number]>();
  for (const entry of publicationStore(app.db).taskPublicationEntries) {
    if (entry.projectId === project.id && !entries.has(entry.taskId))
      entries.set(entry.taskId, entry);
  }
  for (const publication of publications) {
    if (!progressPublicationIsPublished(publication, project.id)) continue;
    const current = new Map<string, { task: Task; waveId: string | null }>();
    for (const frozen of publication.request.snapshot.tasks) {
      const entry = entries.get(frozen.taskId),
        task = tasks.get(frozen.taskId);
      if (
        !task ||
        entry?.state !== 'PUBLISHED' ||
        entry.publicationId !== publication.id ||
        current.has(task.id)
      )
        continue;
      current.set(task.id, { task, waveId: 'waveId' in frozen ? frozen.waveId : null });
    }
    result.set(publication.id, current);
  }
  return result;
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

/** File fixture: the per-project reads, for publicly discoverable projects only, in input order. */
export async function listPublicProjectCards(app: MultiplayerApp, projectIds: string[]): Promise<PublicProjectCard[]> {
  const cards: PublicProjectCard[] = [];
  for (const id of new Set(projectIds)) {
    const project = app.db.projects.find((item) => item.id === id);
    if (!project || !isDiscoverablePublicly(project)) continue;
    try {
      const progress = await getProjectProgress(app, project.slug, null);
      const first = (await app.listProjectMedia(project.slug, null))[0];
      cards.push({ progress, cover: first?.projectId === project.id && first.position === 0 ? first : null });
    } catch (error) {
      // Visibility can change between the reads; omit that card as the Postgres snapshot would.
      if (!(error instanceof DomainError) || error.code !== 'NOT_FOUND') throw error;
    }
  }
  return cards;
}

export async function getProjectProgress(
  app: MultiplayerApp,
  slug: string,
  viewerId: string | null,
): Promise<ProjectProgress> {
  const project = await app.getProjectBySlug(slug, viewerId);
  const current = fileCurrentPublishedTasks(
    app,
    project,
    viewerId,
    publicationStore(app.db).taskPublications,
  );
  const progress = emptyTaskProgress(),
    waves = { total: 0, done: 0 };
  for (const tasks of current.values()) {
    const plan = filePublicationProgress(tasks);
    addTaskProgress(progress, plan.progress);
    for (const wave of plan.waves.values())
      if (wave.total > 0) {
        waves.total++;
        if (wave.done === wave.total) waves.done++;
      }
  }
  const baseline = canReadTaskRows(app, project, viewerId)
    ? app.db.projectProgressBaselines.find((row) => row.projectId === project.id)
    : undefined;
  return {
    project: { ...project },
    progress,
    waves,
    originalBaseline: baseline ? baselineView(baseline) : null,
  };
}

function baselineView(row: ProjectProgressBaselineRecord): ProjectProgressBaseline {
  return {
    projectId: row.projectId,
    taskCount: row.taskCount,
    waveCount: row.waveCount,
    confirmedAt: row.confirmedAt,
  };
}
export function confirmProjectProgressBaseline(
  app: MultiplayerApp,
  actorId: string,
  slug: string,
): Promise<ConfirmProjectProgressBaselineResult> {
  return withTaskPublicationWrite(app, async () => {
    const project = await app.getProjectBySlug(slug, actorId);
    await app.requireCap(actorId, project, 'project.configure');
    if (!canReadTaskRows(app, project, actorId))
      throw new DomainError('NOT_FOUND', 'Published project scope not found');
    const existing = app.db.projectProgressBaselines.find((row) => row.projectId === project.id);
    if (existing) return { baseline: baselineView(existing), created: false };
    const current = fileCurrentPublishedTasks(
      app,
      project,
      actorId,
      publicationStore(app.db).taskPublications,
    );
    const scope: ProjectProgressBaselineRecord['scope'] = [];
    const waves = new Set<string>();
    for (const [publicationId, tasks] of current)
      for (const { task, waveId } of tasks.values()) {
        if (task.status === 'CANCELLED' || task.supersession != null) continue;
        scope.push({ taskId: task.id, publicationId, waveId });
        if (waveId !== null) waves.add(JSON.stringify([publicationId, waveId]));
      }
    if (!scope.length)
      throw new DomainError(
        'INVALID_STATE',
        'Publish at least one current task before confirming the original baseline',
      );
    scope.sort((a, b) => a.taskId.localeCompare(b.taskId));
    const record: ProjectProgressBaselineRecord = {
      projectId: project.id,
      taskCount: scope.length,
      waveCount: waves.size,
      confirmedAt: now(),
      confirmedBy: actorId,
      scope,
    };
    const snapshot = structuredClone(app.db);
    snapshot.projectProgressBaselines.push(structuredClone(record));
    let committed = false;
    const commit = () => {
      if (!committed) {
        app.db.projectProgressBaselines.push(structuredClone(record));
        committed = true;
      }
    };
    await taskPublicationPersistence(app)(snapshot, commit);
    commit();
    return { baseline: baselineView(record), created: true };
  });
}
