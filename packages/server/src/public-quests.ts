import type { TaskSummary } from './query-types.js';

/** One open task of a public project, as an anonymous reader sees it. */
export interface PublicQuest {
  project: { slug: string; name: string; category: string };
  task: TaskSummary;
}

/**
 * Upper bound on quests returned in one read. The board shows at most a few dozen and
 * filters in memory; the cap keeps one read bounded as projects grow.
 */
export const PUBLIC_QUEST_LIMIT = 500;

export const CLOSED_TASK_STATUSES = new Set(['DONE', 'CANCELLED']);
