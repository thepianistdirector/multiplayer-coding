import type { ProjectMedia } from './project-media-form';

/**
 * Which saved public projects the landing features, and in what order.
 *
 * The six prepared research projects lead, in this order. When none of them is
 * saved (a fresh local fixture), the four named seed records stand in, marked as
 * examples. Any other public project, including the previously featured plans,
 * stays on Explore. Visibility on Tanduna is not eligibility, so nothing here is
 * inferred from kind, license, links or repositories.
 */
export const PREPARED_CAMPAIGN_SLUGS = [
  'vital-rehearsal',
  'grid-horizons',
  'earth-rehearsal',
  'civic-safelab',
  'lean-model-lab',
  'research-continuum',
] as const;
export const DEMO_EXAMPLE_SLUGS = ['neon-colony', 'localmind', 'pixel-commons', 'orbital-maps'] as const;

export type LandingState = 'preparing' | 'example';

/** Progress of a plan, counted from saved task statuses only. */
export type PlanProgress = {
  done: number;
  /** CLAIMED, IN_PROGRESS or IN_REVIEW: work someone is on right now. */
  active: number;
  /** BACKLOG, READY or BLOCKED: planned and still open. */
  open: number;
  total: number;
};

export type LandingTask = { id: string; title: string; status: string; href: string };

export type LandingCampaign = {
  /** First image saved on this public project; absent means ordinary fallback art. */
  cover?: ProjectMedia | null;
  slug: string;
  name: string;
  tagline: string;
  owner: string | null;
  state: LandingState;
  category: string;
  href: string;
  tasksHref: string;
  /** First saved story paragraph, when it says more than the tagline. */
  excerpt: string;
  plan: PlanProgress;
  /** Immutable original published count when the project admin confirmed it. */
  originalTaskCount?: number | null;
  members: number;
  releases: number;
  /** Every saved proposal still in DISCUSSION or VOTING; closed decisions are not counted. */
  openDecisions: number;
  /** An open proposal to read next, or null. Never a closed decision. */
  nextDecision: { title: string; status: string; href: string } | null;
  nextTasks: LandingTask[];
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
