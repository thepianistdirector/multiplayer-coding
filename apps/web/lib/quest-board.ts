import type { AppContract, PublicQuest, TaskModelOption, TaskModelRequirement } from '@multiplayer/server';
import { cachedPublicRead } from './public-read-cache';

/** One quest on the board: an open, publicly readable task, its project and its size class. */
export type QuestBoardEntry = PublicQuest;

/** The Gauntlet size classes a contributor can filter by; '' is every size. */
export const QUEST_SIZES = ['S', 'M', 'L'] as const;
export type QuestSize = (typeof QUEST_SIZES)[number];

export type QuestBoardFilters = {
  q: string;
  category: string;
  /** Only quests a contributor can claim now. */
  unclaimed: boolean;
  /** Only quests whose size class, saved or default, is this one; '' shows every quest. */
  size: QuestSize | '';
  /** Which page of the matches, from 1. */
  page: number;
};

export const QUEST_PAGE_SIZE = 48;

export type QuestBoard = {
  /** This page's quests. */
  quests: QuestBoardEntry[];
  categories: string[];
  /** Open quests before filters, so the page can tell "none match" from "none exist". */
  open: number;
  /** Open quests that match the filters, on every page. */
  matching: number;
  page: number;
  pages: number;
};

/** The part of a quest's model instructions its preview shows: each allowed model, and never the
 * maintainer's note. A quest without instructions sends no key at all. */
function allowedModels(requirement: TaskModelRequirement | null): { allowedModels?: TaskModelOption[] } {
  if (!requirement?.allowed.length) return {};
  return { allowedModels: requirement.allowed.map(({ provider, model, minEffort }) => ({ provider, model, minEffort })) };
}

/** One hydration input for the whole grid. The page still renders every ticket on
 * the server. Sending a tree of lazy ticket elements lets later stream chunks
 * suspend the already-started list, replacing user input during hydration. */
export function boardForDisplay(board: QuestBoard) {
  const { categories, open, matching, page, pages } = board;
  const quests = board.quests.map(({ project, task, prohibitedPaths, sizeClass }) => ({
    project: { slug: project.slug, name: project.name },
    task: {
      id: task.id,
      title: task.title,
      goal: task.goal,
      status: task.status,
      available: task.available,
      claim: task.claim ? { displayName: task.claim.displayName } : null,
      wave: task.publication?.wave?.name ?? null,
      allowedPaths: task.allowedPaths,
      requiredCommands: task.requiredCommands,
      criteriaCount: task.acceptanceCriteria.length,
      acceptanceCriteria: task.acceptanceCriteria.slice(0, 3),
      ...allowedModels(task.modelRequirement),
    },
    prohibitedPaths,
    sizeClass,
  }));
  return { categories, open, matching, page, pages, quests };
}

export type QuestBoardDisplay = ReturnType<typeof boardForDisplay>;

/** "1,234 open quests". */
export function openQuestCount(open: number): string {
  return `${open.toLocaleString('en-US')} open ${open === 1 ? 'quest' : 'quests'}`;
}

/** Open quests across every public project, for counts outside the board. */
export async function countOpenQuests(app: AppContract): Promise<number> {
  return (await publicQuestFacets(app)).open;
}

/** The board and the landing count share one public read, cached briefly (see public-read-cache). */
function publicQuestFacets(app: AppContract) {
  return cachedPublicRead('public-quest-facets', () => app.getPublicQuestFacets());
}

export function readQuestFilters(params: Record<string, string | string[] | undefined>): QuestBoardFilters {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));
  return {
    q: first(params.q).trim().slice(0, 120),
    category: first(params.category).trim(),
    unclaimed: first(params.open) === '1',
    size: QUEST_SIZES.find((size) => size === first(params.size).trim().toUpperCase()) ?? '',
    page: /^[1-9]\d{0,4}$/.test(first(params.page)) ? Number(first(params.page)) : 1,
  };
}

/** A filter change starts again from the first page unless it sets `page` itself. */
export function questFilterHref(filters: QuestBoardFilters, change: Partial<QuestBoardFilters>): string {
  const next = { ...filters, page: 1, ...change };
  const query = new URLSearchParams();
  if (next.q) query.set('q', next.q);
  if (next.category) query.set('category', next.category);
  if (next.unclaimed) query.set('open', '1');
  if (next.size) query.set('size', next.size);
  if (next.page > 1) query.set('page', String(next.page));
  const text = query.toString();
  return text ? `/quests?${text}` : '/quests';
}

/**
 * One page of open quests across every public project, as an anonymous reader sees them, so a
 * signed-in maintainer's drafts never reach this public board. The server filters, orders and pages.
 */
export async function loadQuestBoard(app: AppContract, filters: QuestBoardFilters): Promise<QuestBoard> {
  const read = (page: number) =>
    app.searchPublicQuests({
      q: filters.q,
      category: filters.category,
      size: filters.size,
      available: filters.unclaimed,
      limit: QUEST_PAGE_SIZE,
      offset: (page - 1) * QUEST_PAGE_SIZE,
    });
  // Only the front page is kept: most visits ask for it, and every other key comes from the address bar.
  const front = !filters.q && !filters.category && !filters.unclaimed && !filters.size && filters.page === 1;
  const [facets, asked] = await Promise.all([
    publicQuestFacets(app),
    front ? cachedPublicRead('public-quests-front', () => read(1)) : read(filters.page),
  ]);
  const pages = Math.max(1, Math.ceil(asked.total / QUEST_PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  // An old or hand-typed page number past the end shows the last page, not an empty board.
  const result = page === filters.page ? asked : await read(page);
  return { quests: result.quests, categories: facets.categories, open: facets.open, matching: result.total, page, pages };
}

/** "creative-tools" → "Creative tools". */
export function categoryLabel(category: string): string {
  const words = category.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : category;
}
