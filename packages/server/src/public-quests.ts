import type { GauntletSizeClass } from '@multiplayer/domain';
import type { ListedTask } from './task-list-page.js';

/** One open task of a public project, as an anonymous reader sees it. */
export interface PublicQuest {
  project: { slug: string; name: string; category: string };
  task: ListedTask;
  /** Specific exclusions still apply when the allowed paths cover the repository. */
  prohibitedPaths: readonly string[];
  /** The quest's Gauntlet size class: the saved one, or the default when no Gauntlet rules are saved. */
  sizeClass: GauntletSizeClass;
}

export interface PublicQuestQuery {
  /** A literal part of the title, goal, project name, an allowed path or a proof command. Empty matches all. */
  q: string;
  /** Only quests a contributor can claim now. */
  available: boolean;
  /** Only quests of projects in this category; '' or absent matches every one. */
  category?: string;
  /** Only quests whose Gauntlet size class, saved or default, is this one; '' or absent matches every one. */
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
