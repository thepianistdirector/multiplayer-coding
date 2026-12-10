import type { GauntletSizeClass } from '@multiplayer/domain';
import type { TaskSummary } from './query-types.js';

/** One open task of a public project, as an anonymous reader sees it. */
export interface PublicQuest {
  project: { slug: string; name: string; category: string };
  task: TaskSummary;
  /** The quest's saved Gauntlet size class, or null when no Gauntlet rules are saved. */
  sizeClass: GauntletSizeClass | null;
}

/**
 * Upper bound on quests returned in one read. The board shows at most a few dozen and
 * filters in memory; the cap keeps one read bounded as projects grow.
 */
export const PUBLIC_QUEST_LIMIT = 500;

export interface PublicQuestQuery {
  /** Matched against the title, the goal and the project name; '' matches every quest. */
  q: string;
  /** Only quests a contributor can claim now. */
  available: boolean;
  limit: number;
  offset: number;
}

export interface PublicQuestPage {
  /** Every match, not only this page. */
  total: number;
  quests: PublicQuest[];
}
