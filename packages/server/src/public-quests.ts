import type { GauntletSizeClass } from '@multiplayer/domain';
import type { TaskSummary } from './query-types.js';

/** One open task of a public project, as an anonymous reader sees it. */
export interface PublicQuest {
  project: { slug: string; name: string; category: string };
  task: TaskSummary;
  /** Matches the public available filter. The claim still checks the person's role and limit. */
  available: boolean;
  /** The quest's saved Gauntlet size class, or null when no Gauntlet rules are saved. */
  sizeClass: GauntletSizeClass | null;
}

export interface PublicQuestQuery {
  /** Matched against the title, the goal and the project name; '' matches every quest. */
  q: string;
  /** Only quests a contributor can claim now. */
  available: boolean;
  /** Only quests of projects in this category; '' or absent matches every one. */
  category?: string;
  /** Only quests whose saved Gauntlet size class is this one; '' or absent matches every one. */
  size?: GauntletSizeClass | '';
  limit: number;
  offset: number;
}

export interface PublicQuestPage {
  /** Every match, not only this page. */
  total: number;
  quests: PublicQuest[];
}

/** What the board shows around a page: every open quest, counted, and the categories they come from. */
export interface PublicQuestFacets {
  open: number;
  categories: string[];
}
