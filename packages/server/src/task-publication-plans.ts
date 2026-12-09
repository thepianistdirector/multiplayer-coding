import { waveDates } from './wave-dates.js';
import { emptyPublicationProgress, emptyTaskProgress, fileCurrentPublishedTasks, filePublicationProgress, progressTaskStatus, type TaskProgressCounts, type PublicationProgress, type CurrentPublishedTaskState } from './project-progress.js';
import { DomainError, hashTaskRevision } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { TaskPublication } from './task-publication-types.js';
import { publicationHasProviderPass, publicationStore } from './task-publications.js';

export interface PublishedTaskPlanRequest {
  limit?: number;
  cursor?: string;
}
export interface PublishedTaskPlanPage {
  plans: TaskPublication[];
  nextCursor: string | null;
  reset: boolean;
}
export interface PublishedPlanCursor {
  publishedAt: number;
  id: string;
}
export function planPageLimit(input: PublishedTaskPlanRequest): number {
  return Number.isInteger(input.limit) ? Math.max(1, Math.min(25, input.limit!)) : 10;
}
export function decodePlanCursor(
  projectId: string,
  limit: number,
  raw?: string,
): PublishedPlanCursor | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      value.v !== 1 ||
      value.projectId !== projectId ||
      value.limit !== limit ||
      !Number.isSafeInteger(value.publishedAt) ||
      typeof value.id !== 'string' ||
      !value.id ||
      value.id.length > 160
    )
      return null;
    return { publishedAt: value.publishedAt, id: value.id };
  } catch {
    return null;
  }
}
export function comparePublishedPlan(a: PublishedPlanCursor, b: PublishedPlanCursor): number {
  return b.publishedAt - a.publishedAt || Buffer.compare(Buffer.from(b.id), Buffer.from(a.id));
}
export function publishedPlanPage(
  projectId: string,
  limit: number,
  selected: TaskPublication[],
  reset: boolean,
): PublishedTaskPlanPage {
  const plans = selected.slice(0, limit);
  const last = plans.at(-1);
  const nextCursor =
    selected.length > limit && last
      ? Buffer.from(
          JSON.stringify({ v: 1, projectId, limit, publishedAt: last.publishedAt, id: last.id }),
        ).toString('base64url')
      : null;
  return { plans, nextCursor, reset };
}
export async function listPublishedTaskPlans(
  app: MultiplayerApp,
  slug: string,
  viewerId: string | null,
  input: PublishedTaskPlanRequest = {},
): Promise<PublishedTaskPlanPage> {
  const project = await app.getProjectBySlug(slug, viewerId);
  const limit = planPageLimit(input);
  const cursor = decodePlanCursor(project.id, limit, input.cursor);
  const selected = publicationStore(app.db)
    .taskPublications.filter(
      (plan) =>
        plan.projectId === project.id &&
        plan.status === 'PUBLISHED' &&
        plan.publishedAt !== null &&
        publicationHasProviderPass(plan),
    )
    .filter(
      (plan) =>
        !cursor ||
        comparePublishedPlan({ id: plan.id, publishedAt: plan.publishedAt! }, cursor) > 0,
    )
    .sort((a, b) =>
      comparePublishedPlan(
        { id: a.id, publishedAt: a.publishedAt! },
        { id: b.id, publishedAt: b.publishedAt! },
      ),
    )
    .slice(0, limit + 1);
  return publishedPlanPage(
    project.id,
    limit,
    structuredClone(selected),
    Boolean(input.cursor && !cursor),
  );
}

/** A small immutable plan listing; task bodies and review transcripts are read separately. */
export interface PublishedTaskPlanHeader {
  id: string;
  projectId: string;
  proposalId: string;
  optionKey: string;
  publishedAt: number;
  title: string;
  schemaVersion: 1 | 2 | 3;
  taskCount: number;
  progress: TaskProgressCounts;
  unassignedProgress: TaskProgressCounts;
  waves: ({ id: string; name: string; progress: TaskProgressCounts } & import('./wave-dates.js').WaveDates)[];
}
export interface PublishedTaskPlanHeaderPage {
  plans: PublishedTaskPlanHeader[];
  nextCursor: string | null;
  reset: boolean;
}
export interface PublishedTaskPlanTaskRequest {
  pageSize?: number;
  cursor?: string;
}
/** Exact saved display fields, excluding provider transcripts and review control metadata.
 * Historical review text/findings have no universal byte limit; this is one
 * selected publication's display projection, not a fixed-size transport promise.
 */
export interface PublishedPlanReadDisplay {
  snapshotHash: string;
  review: {
    summary: string;
    limitations: string[];
    findings: { taskId: string | null; severity: 'blocking' | 'advisory'; detail: string }[];
    /** The model the submitting maintainer's agent reported for a self-review; null for Tanduna's own reviewer. */
    selfReviewModel: string | null;
  };
}
export interface FrozenTaskReference {
  taskId: string;
  title: string;
  /** Absolute one-based position in this publication, never the current task order. */
  position: number;
}
/** Live state of one frozen quest. editedTitle is the current title when the quest was edited after review, else null. */
export interface PublishedPlanCurrentTask extends CurrentPublishedTaskState {
  editedTitle: string | null;
  /** The poll of the published plan this quest moved to when it was superseded (#129 B), else null. */
  movedTo: { proposalId: string; title: string } | null;
}
export interface PublishedTaskPlanTaskPage {
  /** Live current binding only; null never implies completion of a frozen historical item. */
  currentTasks: PublishedPlanCurrentTask[];
  plan: PublishedTaskPlanHeader;
  display: PublishedPlanReadDisplay;
  /** Only page prerequisites and review-finding task IDs that exist in this snapshot. */
  references: FrozenTaskReference[];
  /** Exact saved items, not current task rows or a partial review request. */
  tasks: { position: number; task: TaskPublication['request']['snapshot']['tasks'][number] }[];
  page: { size: number; nextCursor: string | null; reset: boolean };
}
export function publishedTaskPageSize(input: PublishedTaskPlanTaskRequest): number {
  return Number.isInteger(input.pageSize) ? Math.min(100, Math.max(1, input.pageSize!)) : 50;
}
export function publishedTaskPosition(
  projectId: string,
  publicationId: string,
  size: number,
  count: number,
  raw?: string,
): number | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    if (
      Object.keys(row).sort().join(',') !== 'pageSize,position,projectId,publicationId,v' ||
      row.v !== 1 ||
      row.projectId !== projectId ||
      row.publicationId !== publicationId ||
      row.pageSize !== size ||
      !Number.isSafeInteger(row.position) ||
      (row.position as number) < 1 ||
      (row.position as number) >= count
    )
      return null;
    return row.position as number;
  } catch {
    return null;
  }
}
export function publishedTaskNavigation(
  plan: PublishedTaskPlanHeader,
  size: number,
  lastPosition: number,
  hasMore: boolean,
  reset: boolean,
): PublishedTaskPlanTaskPage['page'] {
  return {
    size,
    reset,
    nextCursor: hasMore
      ? Buffer.from(
          JSON.stringify({
            v: 1,
            projectId: plan.projectId,
            publicationId: plan.id,
            pageSize: size,
            position: lastPosition,
          }),
        ).toString('base64url')
      : null,
  };
}
export function publicationHeader(publication: TaskPublication, progress: PublicationProgress = emptyPublicationProgress()): PublishedTaskPlanHeader {
  const snapshot = publication.request.snapshot;
  return {
    id: publication.id,
    projectId: publication.projectId,
    proposalId: publication.proposalId,
    optionKey: publication.optionKey,
    publishedAt: publication.publishedAt!,
    title: snapshot.approval.title,
    schemaVersion: snapshot.schemaVersion,
    taskCount: snapshot.tasks.length,
    progress: progress.progress,
    unassignedProgress: progress.unassignedProgress,
    waves:
      snapshot.schemaVersion === 1
        ? []
        : snapshot.waves.map((wave) => ({ id: wave.id, name: wave.name, ...waveDates(wave), progress: progress.waves.get(wave.id) ?? emptyTaskProgress() })),
  };
}
export async function listPublishedTaskPlanHeaders(
  app: MultiplayerApp,
  slug: string,
  viewerId: string | null,
  input: PublishedTaskPlanRequest = {},
): Promise<PublishedTaskPlanHeaderPage> {
  const project = await app.getProjectBySlug(slug, viewerId);
  const limit = planPageLimit(input),
    cursor = decodePlanCursor(project.id, limit, input.cursor);
  const selected = publicationStore(app.db)
    .taskPublications.filter(
      (plan) =>
        plan.projectId === project.id &&
        plan.status === 'PUBLISHED' &&
        plan.publishedAt !== null &&
        publicationHasProviderPass(plan),
    )
    .filter(
      (plan) =>
        !cursor ||
        comparePublishedPlan({ id: plan.id, publishedAt: plan.publishedAt! }, cursor) > 0,
    )
    .sort((a, b) =>
      comparePublishedPlan(
        { id: a.id, publishedAt: a.publishedAt! },
        { id: b.id, publishedAt: b.publishedAt! },
      ),
    )
    .slice(0, limit + 1);
  const last = selected.slice(0, limit).at(-1);
  const current = fileCurrentPublishedTasks(app,project,viewerId,selected);
  return {
    plans: selected.slice(0, limit).map(plan => publicationHeader(plan,filePublicationProgress(current.get(plan.id)))),
    nextCursor:
      selected.length > limit && last
        ? Buffer.from(
            JSON.stringify({
              v: 1,
              projectId: project.id,
              limit,
              publishedAt: last.publishedAt,
              id: last.id,
            }),
          ).toString('base64url')
        : null,
    reset: Boolean(input.cursor && !cursor),
  };
}
function publicationDisplay(publication: TaskPublication): PublishedPlanReadDisplay {
  const review = publication.review;
  if (review.status !== 'PASSED') throw new DomainError('NOT_FOUND', 'Task publication not found');
  return {
    snapshotHash: publication.request.snapshotHash,
    review: {
      summary: review.summary,
      limitations: [...review.limitations],
      findings: review.findings.map(({ taskId, severity, detail }) => ({
        taskId,
        severity,
        detail,
      })),
      selfReviewModel: review.evidence.kind === 'maintainer_agent' ? review.evidence.model : null,
    },
  };
}
/** Keep IDs deduplicated; an absent historical reference deliberately stays absent. */
export function wantedFrozenTaskIds(
  tasks: PublishedTaskPlanTaskPage['tasks'],
  display: PublishedPlanReadDisplay,
): string[] {
  return [
    ...new Set([
      ...tasks.flatMap(({ task }) => task.dependsOnTaskIds),
      ...display.review.findings.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
    ]),
  ];
}
export async function getPublishedTaskPlanTaskPage(
  app: MultiplayerApp,
  slug: string,
  publicationId: string,
  viewerId: string | null,
  input: PublishedTaskPlanTaskRequest = {},
): Promise<PublishedTaskPlanTaskPage> {
  const project = await app.getProjectBySlug(slug, viewerId);
  const publication = publicationStore(app.db).taskPublications.find(
    (plan) =>
      plan.id === publicationId &&
      plan.projectId === project.id &&
      plan.status === 'PUBLISHED' &&
      plan.publishedAt !== null &&
      publicationHasProviderPass(plan),
  );
  if (!publication) throw new DomainError('NOT_FOUND', 'Task publication not found');
  const current = fileCurrentPublishedTasks(app,project,viewerId,[publication]).get(publication.id);
  const plan = publicationHeader(publication,filePublicationProgress(current)),
    size = publishedTaskPageSize(input);
  const position = publishedTaskPosition(
    project.id,
    publicationId,
    size,
    plan.taskCount,
    input.cursor,
  );
  const start = position ?? 0;
  // Slice before cloning: never copy every frozen task merely to return one page.
  const tasks = structuredClone(publication.request.snapshot.tasks.slice(start, start + size)).map(
    (task, index) => ({ position: start + index + 1, task }),
  );
  const display = publicationDisplay(publication);
  const wanted = new Set(wantedFrozenTaskIds(tasks, display));
  const references: FrozenTaskReference[] = [];
  if (wanted.size)
    publication.request.snapshot.tasks.forEach((task, index) => {
      if (wanted.has(task.taskId))
        references.push({ taskId: task.taskId, title: task.fields.title, position: index + 1 });
    });
  return {
    currentTasks: await Promise.all(tasks.map(async ({ task }) => {
      const live = current?.get(task.taskId)?.task;
      return {
        taskId: task.taskId,
        status: live ? progressTaskStatus(live.status) : null,
        editedTitle: live && live.revisionHash !== (await hashTaskRevision(task.fields)) ? live.title : null,
        movedTo: live?.supersession && live.supersession.kind !== 'closed' ? { proposalId: live.supersession.replacementProposalId, title: live.supersession.replacementPlanTitle } : null,
      };
    })),
    plan,
    display,
    references,
    tasks,
    page: publishedTaskNavigation(
      plan,
      size,
      start + tasks.length,
      start + tasks.length < plan.taskCount,
      Boolean(input.cursor && position === null),
    ),
  };
}
