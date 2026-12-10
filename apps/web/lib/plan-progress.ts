/** Progress of a plan, counted from saved task statuses only. */
export type PlanProgress = {
  done: number;
  /** CLAIMED, IN_PROGRESS or IN_REVIEW: work someone is on right now. */
  active: number;
  /** BACKLOG, READY or BLOCKED: planned and still open. */
  open: number;
  total: number;
};

const ACTIVE = new Set(['CLAIMED', 'IN_PROGRESS', 'IN_REVIEW']);
const CLOSED = new Set(['DONE', 'CANCELLED']);

/** Counts a task list into a plan meter. Cancelled tasks leave the plan entirely. */
export function planProgress(tasks: readonly { status: string }[]): PlanProgress {
  let done = 0;
  let active = 0;
  let open = 0;
  for (const task of tasks) {
    if (task.status === 'DONE') done += 1;
    else if (ACTIVE.has(task.status)) active += 1;
    else if (!CLOSED.has(task.status)) open += 1;
  }
  return { done, active, open, total: done + active + open };
}
