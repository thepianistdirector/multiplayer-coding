import Link from 'next/link';
import type { TaskPrerequisite } from '../../lib/task-prerequisites';
import { humanize } from './labels';

export function TaskPrerequisites({ taskIds, prerequisites, taskHrefBase }: {
  taskIds: readonly string[];
  prerequisites: readonly TaskPrerequisite[];
  taskHrefBase: string;
}) {
  if (!taskIds.length) return null;
  const byId = new Map(prerequisites.map((item) => [item.taskId, item]));
  return <section className="min-w-0 space-y-2 break-words" aria-label="Prerequisites">
    <h3 className="font-medium">Prerequisites</h3>
    <ul className="space-y-3">
      {taskIds.map((taskId) => {
        const item = byId.get(taskId);
        return <li key={taskId} className="min-w-0">
          {item?.read === 'available' ? <Link className="break-words underline underline-offset-4 hover:decoration-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--focus-ring)]" href={`${taskHrefBase}/${encodeURIComponent(taskId)}`}>{item.title}</Link> : <p className="font-medium">{item?.read === 'unavailable' ? 'Unavailable prerequisite' : 'Prerequisite not loaded'}</p>}
          <p>Recorded status: {item?.read === 'available' && item.status ? humanize(item.status) : 'Unknown'}</p>
          {item?.read !== 'available' ? <>
            <code className="block break-all text-xs td-muted">{taskId}</code>
            <p className="td-muted">{item?.read === 'unavailable' ? 'This task is unavailable to this view.' : item?.read === 'failed' ? 'Its status could not be loaded. Refresh to retry.' : 'This page reached its prerequisite lookup limit. Its status has not been checked.'}</p>
          </> : null}
        </li>;
      })}
    </ul>
    <p className="td-muted">These are recorded task statuses, not verification of completed work. A claim coordinates work; it does not confirm prerequisites are satisfied or authorize implementation.</p>
  </section>;
}
