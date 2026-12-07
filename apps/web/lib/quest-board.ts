import type { AppContract, TaskSummary } from '@multiplayer/server';
import { isPublicProject } from './campaign-discovery';

/** One quest on the board: an open, publicly readable task and the project it belongs to. */
export type QuestBoardEntry = {
  project: { slug: string; name: string; category: string };
  task: TaskSummary;
};

export type QuestBoardFilters = {
  q: string;
  category: string;
  /** Only quests nobody has claimed yet. */
  unclaimed: boolean;
  /** Show every match instead of the first QUEST_PAGE_SIZE. */
  all: boolean;
};

export const QUEST_PAGE_SIZE = 48;

export type QuestBoard = {
  quests: QuestBoardEntry[];
  categories: string[];
  /** Open quests before filters, so the page can tell "none match" from "none exist". */
  total: number;
};

const CLOSED = new Set(['DONE', 'CANCELLED']);

export function readQuestFilters(params: Record<string, string | string[] | undefined>): QuestBoardFilters {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));
  return {
    q: first(params.q).trim().slice(0, 120),
    category: first(params.category).trim(),
    unclaimed: first(params.open) === '1',
    all: first(params.all) === '1',
  };
}

/** A filter change starts again from the first page unless it sets `all` itself. */
export function questFilterHref(filters: QuestBoardFilters, change: Partial<QuestBoardFilters>): string {
  const next = { ...filters, all: false, ...change };
  const query = new URLSearchParams();
  if (next.q) query.set('q', next.q);
  if (next.category) query.set('category', next.category);
  if (next.unclaimed) query.set('open', '1');
  if (next.all) query.set('all', '1');
  const text = query.toString();
  return text ? `/quests?${text}` : '/quests';
}

/**
 * Unclaimed quests first, then by project and roadmap position. Pure so it can be
 * tested without an app instance.
 */
export function filterQuests(entries: readonly QuestBoardEntry[], filters: QuestBoardFilters): QuestBoardEntry[] {
  const needle = filters.q.toLowerCase();
  return entries
    .filter(({ task }) => !CLOSED.has(task.status))
    .filter(({ project }) => !filters.category || project.category === filters.category)
    .filter(({ task }) => !filters.unclaimed || task.claim === null)
    .filter(
      ({ project, task }) =>
        !needle ||
        task.title.toLowerCase().includes(needle) ||
        task.goal.toLowerCase().includes(needle) ||
        project.name.toLowerCase().includes(needle),
    )
    .sort((a, b) => {
      const claimed = Number(a.task.claim !== null) - Number(b.task.claim !== null);
      if (claimed !== 0) return claimed;
      if (a.project.name !== b.project.name) return a.project.name.localeCompare(b.project.name);
      return (a.task.publication?.roadmapPosition ?? 0) - (b.task.publication?.roadmapPosition ?? 0);
    });
}

/**
 * Open quests across every public project, as an anonymous reader sees them, so a signed-in
 * maintainer's drafts never reach this public board. There is no cross-project task query in the
 * contract yet, so this reads each public project's open task pages through the same scoped call
 * the project page uses, following the cursor; visibility and publication rules stay the server's.
 */
export async function loadQuestBoard(app: AppContract, filters: QuestBoardFilters): Promise<QuestBoard> {
  const projects = (await app.searchProjects(null, '')).filter(isPublicProject);
  const pages = await Promise.all(
    projects.map(async (project) => {
      const entries: QuestBoardEntry[] = [];
      try {
        let cursor: string | undefined;
        do {
          const page = await app.listProjectTaskPage(project.slug, null, { view: 'open', pageSize: 100, cursor });
          for (const task of page.tasks) entries.push({ project: { slug: project.slug, name: project.name, category: project.category }, task });
          cursor = page.page.nextCursor ?? undefined;
        } while (cursor);
        return entries;
      } catch (error) {
        // A project that became unreadable between the two reads is skipped; anything else is a real failure.
        const code = (error as { code?: string } | null)?.code;
        if (code === 'NOT_FOUND' || code === 'FORBIDDEN') return [];
        throw error;
      }
    }),
  );
  const all = pages.flat().filter(({ task }) => !CLOSED.has(task.status));
  const categories = [...new Set(all.map(({ project }) => project.category).filter(Boolean))].sort();
  return { quests: filterQuests(all, filters), categories, total: all.length };
}

/** "creative-tools" → "Creative tools". */
export function categoryLabel(category: string): string {
  const words = category.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
