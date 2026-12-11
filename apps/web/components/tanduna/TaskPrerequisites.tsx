import Link from 'next/link';
import type { TaskPrerequisite } from '../../lib/task-prerequisites';
import { humanize } from './labels';

export function TaskPrerequisites({ taskIds, prerequisites, taskHrefBase, showIds = true, heading: Heading = 'h3' }: {
  taskIds: readonly string[];
  prerequisites: readonly TaskPrerequisite[];
  taskHrefBase: string;
  /** False where the page keeps ids folded away. */
  showIds?: boolean;
  heading?: 'h2' | 'h3';
}) {
  if (!taskIds.length) return null;
  const byId = new Map(prerequisites.map((item) => [item.taskId, item]));
  return <section className="min-w-0 space-y-2 break-words" aria-label="Prerequisites">
    <Heading className="font-medium">Prerequisites</Heading>
    <ul className="space-y-3">
      {taskIds.map((taskId) => {
        const item = byId.get(taskId);
        return <li key={taskId} className="min-w-0">
          {item?.read === 'available' ? <Link className="break-words underline underline-offset-4 hover:decoration-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--focus-ring)]" href={`${taskHrefBase}/${encodeURIComponent(taskId)}`}>{item.title}</Link> : <p className="font-medium">{item?.read === 'unavailable' ? 'Unavailable prerequisite' : 'Prerequisite not loaded'}</p>}
          <p>Status: {item?.read === 'available' && item.status ? humanize(item.status) : 'Unknown'}</p>
          {item?.read !== 'available' ? <>
            {showIds ? <code className="block break-all text-[12px] td-muted">{taskId}</code> : null}
            <p className="td-muted">{item?.read === 'unavailable' ? 'Not visible to you.' : item?.read === 'failed' ? 'Could not load. Refresh to retry.' : 'Not checked.'}</p>
          </> : null}
        </li>;
      })}
    </ul>
  </section>;
}
