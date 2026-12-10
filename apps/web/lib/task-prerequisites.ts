import { TASK_STATUSES, isDomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';

export interface TaskPrerequisite {
  taskId: string;
  title: string | null;
  status: string | null;
  read: 'available' | 'unavailable' | 'failed' | 'not_loaded';
}

/** Only a prerequisite read as done or cancelled counts; an unread one is not assumed finished. */
export function prerequisiteClosed(item: TaskPrerequisite): boolean {
  return item.status === 'DONE' || item.status === 'CANCELLED';
}

/** `waiting`: one is known to be unfinished. `unknown`: none is, but one could not be read. */
export type PrerequisiteHold = 'waiting' | 'unknown' | null;

export function prerequisiteHold(items: readonly TaskPrerequisite[]): PrerequisiteHold {
  if (items.some((item) => item.status !== null && !prerequisiteClosed(item))) return 'waiting';
  return items.every(prerequisiteClosed) ? null : 'unknown';
}

const DIRECT_READ_LIMIT = 5;
const PAGE_SIZE = 100;

function unavailable(taskId: string, read: TaskPrerequisite['read']): TaskPrerequisite {
  return { taskId, title: null, status: null, read };
}
function observed(task: { id: string; title: string; status: string }): TaskPrerequisite {
  return {
    taskId: task.id, title: task.title,
    status: (TASK_STATUSES as readonly string[]).includes(task.status) ? task.status : null,
    read: 'available',
  };
}

/** No writes or readiness inference. At most five direct reads, or one bounded page plus five reads. */
export async function loadTaskPrerequisites(
  app: Pick<AppContract, 'getScopedTaskView' | 'listProjectTaskPage'>,
  projectSlug: string,
  taskIds: readonly string[],
  viewerId: string | null,
): Promise<TaskPrerequisite[]> {
  const ids = [...new Set(taskIds)];
  if (!ids.length) return [];
  const found = new Map<string, TaskPrerequisite>();
  if (ids.length > DIRECT_READ_LIMIT) {
    try {
      const page = await app.listProjectTaskPage(projectSlug, viewerId, { view: 'all', pageSize: PAGE_SIZE });
      const wanted = new Set(ids);
      for (const task of page.tasks) if (wanted.has(task.id)) found.set(task.id, observed(task));
    } catch {
      return ids.map((id) => unavailable(id, 'failed'));
    }
  }
  const missing = ids.filter((id) => !found.has(id));
  await Promise.all(missing.slice(0, DIRECT_READ_LIMIT).map(async (id) => {
    try {
      const { task } = await app.getScopedTaskView(projectSlug, id, viewerId);
      found.set(id, task.id === id ? observed(task) : unavailable(id, 'unavailable'));
    } catch (error) {
      const absent = isDomainError(error) && (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN');
      found.set(id, unavailable(id, absent ? 'unavailable' : 'failed'));
    }
  }));
  return ids.map((id) => found.get(id) ?? unavailable(id, 'not_loaded'));
}
