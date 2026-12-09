import type { PublishedTaskPlanTaskPage } from '@multiplayer/server';
import type { ProgressCounts } from '../components/tanduna/ProjectProgress';
import { progressCountsDisplay } from './project-progress';
import { waveLabel } from './wave-label';
import { waveDateRange } from '../components/tanduna/wave-dates';
import {
  taskPlanDisplayPlannedTask,
  taskPlanDisplayTask,
  taskPlanDisplayWavedTask,
  type TaskPlanDisplayFinding,
  type TaskPlanDisplayPlannedTask,
  type TaskPlanDisplayTask,
  type TaskPlanDisplayWave,
  type TaskPlanDisplayWavedTask,
} from './task-plan-display';

/*
 * Pure projection of one bounded task-page read (`getPublishedTaskPlanTaskPage`)
 * into the display-only data the page view renders, plus the query and link
 * rules of the public roadmap. This runs on the server before the client
 * boundary. Every field is selected by name: publication, project and proposal
 * ids, the publication date, revision ids and anything the backend adds later
 * stay out of the Flight payload until somebody adds them here.
 *
 * The input is the backend's read projection. Nothing here rebuilds a
 * TaskPublication, a review request or a whole snapshot from a page; the page
 * is displayed as the page it is, with absolute positions from the backend.
 */

type PageTask = PublishedTaskPlanTaskPage['tasks'][number]['task'];
type PageWavedTask = Extract<PageTask, { waveId: string | null }>;
type PagePlannedTask = Extract<PageTask, { planningRequirements: unknown }>;
type PageWave = PublishedTaskPlanTaskPage['plan']['waves'][number];
type PageFinding = PublishedTaskPlanTaskPage['display']['review']['findings'][number];
type PageReference = PublishedTaskPlanTaskPage['references'][number];

export interface PublishedPlanPageItem<T extends TaskPlanDisplayTask> {
  /** Absolute one-based position in the publication, as returned by the backend. */
  position: number;
  task: T;
}

/** A frozen title for a task that this page refers to but may not contain. */
export interface PublishedPlanPageReference {
  taskId: string;
  title: string;
  position: number;
}

export interface PublishedPlanPageReview {
  summary: string;
  findings: TaskPlanDisplayFinding[];
  limitations: string[];
  selfReviewModel: string | null;
}

export type PublishedPlanPageSnapshot =
  | { schemaVersion: 1; tasks: PublishedPlanPageItem<TaskPlanDisplayTask>[] }
  | { schemaVersion: 2; waves: TaskPlanDisplayWave[]; tasks: PublishedPlanPageItem<TaskPlanDisplayWavedTask>[] }
  | { schemaVersion: 3; waves: TaskPlanDisplayWave[]; tasks: PublishedPlanPageItem<TaskPlanDisplayPlannedTask>[] };

export interface PublishedPlanPageDisplay {
  progress: ProgressCounts;
  unassignedProgress: ProgressCounts;
  /** dates: the wave's saved calendar range, as the roadmap's Next waves shows it; null when none was saved. */
  waveProgress: { id: string; name: string; dates: string | null; progress: ProgressCounts }[];
  /** editedTitle: the current title when the quest was edited after review, else null. */
  currentTasks: { taskId: string; status: string | null; editedTitle: string | null; movedTo: { proposalId: string; title: string } | null }[];
  optionKey: string;
  /** Tasks in the whole publication, not on this page. */
  taskCount: number;
  /** The frozen record identifier shown to the reader. */
  snapshotHash: string;
  review: PublishedPlanPageReview;
  references: PublishedPlanPageReference[];
  snapshot: PublishedPlanPageSnapshot;
  page: {
    /** Absolute position of the first and last task on this page. */
    first: number;
    last: number;
    nextCursor: string | null;
    /** The backend ignored the supplied cursor and returned the first page. */
    reset: boolean;
  };
}

function isWaved(task: PageTask): task is PageWavedTask {
  return 'waveId' in task;
}

function isPlanned(task: PageTask): task is PagePlannedTask {
  return 'waveId' in task && 'planningRequirements' in task && 'planningSourceEvidence' in task;
}

function inconsistent(what: string): never {
  throw new TypeError(`Inconsistent published task plan page: ${what}`);
}

function displayWave(wave: PageWave): TaskPlanDisplayWave {
  return { id: wave.id, name: wave.name };
}

function displayFinding(finding: PageFinding): TaskPlanDisplayFinding {
  return { taskId: finding.taskId, severity: finding.severity, detail: finding.detail };
}

function displayReference(reference: PageReference): PublishedPlanPageReference {
  return { taskId: reference.taskId, title: reference.title, position: reference.position };
}

/** Positions must be the backend's absolute ordinals: integers, ascending by one, inside the publication. */
function positions(page: PublishedTaskPlanTaskPage): number[] {
  const values = page.tasks.map((item) => item.position);
  if (values.length === 0) inconsistent('a page with no task');
  values.forEach((position, index) => {
    if (!Number.isSafeInteger(position) || position < 1 || position > page.plan.taskCount) inconsistent(`position ${position}`);
    const previous = values[index - 1];
    if (index > 0 && position !== (previous ?? 0) + 1) inconsistent(`position ${position} after ${previous}`);
  });
  return values;
}

function pageSnapshot(page: PublishedTaskPlanTaskPage): PublishedPlanPageSnapshot {
  const version = page.plan.schemaVersion;
  switch (version) {
    case 1:
      return {
        schemaVersion: 1,
        tasks: page.tasks.map(({ position, task }) => ({ position, task: taskPlanDisplayTask(task) })),
      };
    case 2:
      return {
        schemaVersion: 2,
        waves: page.plan.waves.map(displayWave),
        tasks: page.tasks.map(({ position, task }) =>
          isWaved(task) ? { position, task: taskPlanDisplayWavedTask(task) } : inconsistent(`version 2 item ${task.taskId} without a wave`),
        ),
      };
    case 3:
      return {
        schemaVersion: 3,
        waves: page.plan.waves.map(displayWave),
        tasks: page.tasks.map(({ position, task }) =>
          isPlanned(task) ? { position, task: taskPlanDisplayPlannedTask(task) } : inconsistent(`version 3 item ${task.taskId} without planning fields`),
        ),
      };
    default:
      return inconsistent(`schema version ${String(version satisfies never)}`);
  }
}

/** The whole display DTO for one page of one publication. Plain data, safe to hand to a client component. */
export function publishedTaskPlanPageDisplay(page: PublishedTaskPlanTaskPage): PublishedPlanPageDisplay {
  const ordinals = positions(page);
  const snapshot = pageSnapshot(page);
  if (page.currentTasks.length !== page.tasks.length || page.currentTasks.some((item, index) => item.taskId !== page.tasks[index]?.task.taskId)) inconsistent('current task metadata does not match the frozen page');
  return {
    progress: progressCountsDisplay(page.plan.progress),
    unassignedProgress: progressCountsDisplay(page.plan.unassignedProgress),
    waveProgress: page.plan.waves.map(wave => ({ id: wave.id, name: wave.name, dates: waveDateRange(wave), progress: progressCountsDisplay(wave.progress) })),
    currentTasks: page.currentTasks.map(item => ({ taskId: item.taskId, status: item.status, editedTitle: item.editedTitle, movedTo: item.movedTo ? { proposalId: item.movedTo.proposalId, title: item.movedTo.title } : null })),
    optionKey: page.plan.optionKey,
    taskCount: page.plan.taskCount,
    snapshotHash: page.display.snapshotHash,
    review: {
      summary: page.display.review.summary,
      findings: page.display.review.findings.map(displayFinding),
      limitations: [...page.display.review.limitations],
      selfReviewModel: page.display.review.selfReviewModel ?? null,
    },
    references: page.references.map(displayReference),
    snapshot,
    page: {
      first: ordinals[0] ?? inconsistent('a page with no task'),
      last: ordinals[ordinals.length - 1] ?? inconsistent('a page with no task'),
      nextCursor: page.page.nextCursor,
      reset: page.page.reset,
    },
  };
}

/**
 * Frozen title for a task id: from this publication's reference projection first,
 * then from a task on this page, otherwise the exact id. Never a current task title.
 */
export function publishedPlanPageTitle(display: PublishedPlanPageDisplay, taskId: string): string {
  return (
    display.references.find((reference) => reference.taskId === taskId)?.title ??
    display.snapshot.tasks.find((item) => item.task.taskId === taskId)?.task.fields.title ??
    taskId
  );
}

export interface PublishedPlanPageGroup<T extends TaskPlanDisplayTask = TaskPlanDisplayTask> {
  id: string;
  label: string;
  tasks: PublishedPlanPageItem<T>[];
}

/**
 * The page's tasks grouped by frozen wave, labelled with the wave's number and
 * name in the complete header wave list, so a wave keeps its number on every
 * page it spans. Waves with no task on this page are omitted; that says nothing
 * about them. Version 1 has no waves and keeps its legacy label.
 */
export function publishedPlanPageGroups(snapshot: PublishedPlanPageSnapshot): PublishedPlanPageGroup[] {
  if (snapshot.schemaVersion === 1) return [{ id: 'legacy', label: 'Unassigned — no wave was recorded.', tasks: snapshot.tasks }];
  const tasks: PublishedPlanPageItem<TaskPlanDisplayWavedTask>[] = snapshot.tasks;
  return [
    ...snapshot.waves.map((wave, index) => ({
      id: wave.id,
      label: waveLabel(index + 1, wave.name),
      tasks: tasks.filter((item) => item.task.waveId === wave.id),
    })),
    { id: 'unassigned', label: 'Unassigned', tasks: tasks.filter((item) => item.task.waveId === null) },
  ].filter((group) => group.tasks.length > 0);
}

/** True when the page does not show the whole publication, so the range and links are needed. */
export function publishedPlanPageIsPaged(display: PublishedPlanPageDisplay): boolean {
  return display.page.first !== 1 || display.page.last !== display.taskCount;
}

/* ---- Query and links ---- */

export const ROADMAP_HEADER_CURSOR_KEY = 'cursor';
export const ROADMAP_TASK_CURSOR_PREFIX = 'taskCursor.';
/** Same bound the backend cursor decoders apply; a longer value is never a valid cursor. */
const CURSOR_MAX_LENGTH = 4096;

export type RoadmapQuery = Record<string, string | string[] | undefined>;

export interface RoadmapTaskCursorRequest {
  /** The one string to pass to the backend, which applies its own validity rules. */
  cursor: string | null;
  /** The entry was duplicated or unusable, so the plan starts from its first page. */
  malformed: boolean;
}

export function roadmapTaskCursorKey(publicationId: string): string {
  return `${ROADMAP_TASK_CURSOR_PREFIX}${publicationId}`;
}

/** One bounded string per listed plan. Duplicates and over-long values reset that plan; nothing is guessed. */
export function readRoadmapTaskCursor(query: RoadmapQuery, publicationId: string): RoadmapTaskCursorRequest {
  const value = Object.hasOwn(query, roadmapTaskCursorKey(publicationId)) ? query[roadmapTaskCursorKey(publicationId)] : undefined;
  if (value === undefined || value === '') return { cursor: null, malformed: false };
  if (Array.isArray(value) || value.length > CURSOR_MAX_LENGTH) return { cursor: null, malformed: true };
  return { cursor: value, malformed: false };
}

export interface RoadmapListedPlanCursor {
  publicationId: string;
  /** The plan's task cursor as accepted by the backend on this render, or null on its first page. */
  cursor: string | null;
}

/**
 * A roadmap address from the header cursor and the listed plans' task cursors, in
 * listing order. Entries for plans not listed never appear, because they are not
 * given here.
 */
export function roadmapHref(base: string, headerCursor: string | null, plans: readonly RoadmapListedPlanCursor[]): string {
  const params = new URLSearchParams();
  if (headerCursor) params.set(ROADMAP_HEADER_CURSOR_KEY, headerCursor);
  for (const plan of plans) if (plan.cursor) params.set(roadmapTaskCursorKey(plan.publicationId), plan.cursor);
  // Every one of these links pages the technical plan list, so a link with no cursor left keeps it open.
  if (!params.size) params.set('plans', '1');
  return `${base}?${params.toString()}`;
}

export interface PublishedPlanPageLinks {
  nextHref: string | null;
  firstHref: string | null;
}

/**
 * The DOM id of a listed plan's article, so that plan's own task-page links can
 * name it as a native fragment target: the browser lands on the plan being
 * paged instead of the top of the roadmap, with or without JS. Publication ids
 * are already in the query; this is not a new authority, only an anchor.
 */
export function roadmapPlanFragment(publicationId: string): string {
  return `plan-${publicationId}`;
}

/**
 * The two task-page links of one listed plan. Each keeps the header cursor and
 * every other listed plan's accepted task cursor, so moving one plan never moves
 * another, and each ends in this plan's own fragment. `Next` exists only with a
 * next cursor; `First` only when the plan is past its first page or its cursor
 * was reset.
 */
export function publishedPlanPageLinks(input: {
  base: string;
  headerCursor: string | null;
  plans: readonly RoadmapListedPlanCursor[];
  publicationId: string;
  display: PublishedPlanPageDisplay;
  reset: boolean;
}): PublishedPlanPageLinks {
  const others = (cursor: string | null) =>
    input.plans.map((plan) => (plan.publicationId === input.publicationId ? { publicationId: plan.publicationId, cursor } : plan));
  const nextCursor = input.display.page.nextCursor;
  const target = `#${roadmapPlanFragment(input.publicationId)}`;
  return {
    nextHref: nextCursor ? `${roadmapHref(input.base, input.headerCursor, others(nextCursor))}${target}` : null,
    firstHref: input.display.page.first !== 1 || input.reset ? `${roadmapHref(input.base, input.headerCursor, others(null))}${target}` : null,
  };
}
