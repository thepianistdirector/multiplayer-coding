import { taskWorkStatus } from '../../lib/task-work-status';
import { TaskPublicationStatus } from './TaskPublicationStatus';
import Link from 'next/link';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { ModelChips } from './TaskModel';
import { StatusDot, StatusTag } from './Tag';
import { plural } from './labels';
import type { TaskSummary } from '../../lib/scoped';

/** Counts describe visible saved work after publication state has been considered. */
export type TaskReadiness = {
  /** Published or legacy tasks marked READY; existing claim and execution gates still apply. */
  ready: number;
  /** Tasks already claimed, in progress, blocked or in review: taken, not open to a new contributor. */
  underway: number;
  /** Planned tasks not yet marked ready. */
  backlog: number;
  /** Open drafts and submissions not yet published. */
  unpublished: number;
  /** Done or cancelled. */
  closed: number;
  /** Every task that is not closed. */
  open: number;
};

/** Short state line for a footnote: counts by state, or the reason nothing can be picked. */
export function readinessSummary(r: TaskReadiness): string {
  if (r.open === 0) return r.closed > 0 ? 'All quests done or cancelled.' : 'No quests yet.';
  const parts = [
    r.ready > 0 ? `${r.ready} Ready` : null,
    r.underway > 0 ? `${r.underway} claimed or underway` : null,
    r.backlog > 0 ? `${r.backlog} planned` : null,
    r.unpublished > 0 ? `${r.unpublished} awaiting publication` : null,
  ].filter((part): part is string => part !== null);
  return `${parts.join(', ')}.`;
}

/**
 * Task rows: status, title, the facts a contributor scans for (acceptance
 * criteria, saved revision), the status word, and the saved brief. The brief is a
 * plain anchor to the existing Markdown route, like the task page: the browser
 * owns the attachment. Downloading it reserves nothing and proves no work.
 */
export function ProjectWorkListTasks({ slug, tasks }: { slug: string; tasks: TaskSummary[] }) {
  return (
    <ul className="td-list">
      {tasks.map((task) => {
        const workStatus = taskWorkStatus(task.status, task.publication);
        return (
          <li key={task.id} className="td-row">
            <StatusDot kind="task" status={workStatus} />
            <div className="td-row-main">
              <Link href={`/projects/${slug}/quests/${task.id}`} className="td-row-title">
                {task.title}
              </Link>
              <TaskPublicationStatus publication={task.publication ?? null} draftLabel={workStatus !== 'DRAFT'} />
              <p className="td-row-facts">
                {task.claim ? (
                  <span className="td-row-claim">
                    <Avatar name={task.claim.displayName} />
                    {task.claim.displayName}
                  </span>
                ) : null}
                <span className="whitespace-nowrap">
                  {task.acceptanceCriteria.length > 0
                    ? plural(task.acceptanceCriteria.length, 'criterion', 'criteria')
                    : 'No acceptance criteria'}
                </span>
                {/* JSX leaves no space between facts; <wbr /> gives each boundary a line-break opportunity. */}
                <wbr />
                <span className="whitespace-nowrap">
                  {task.requiredCommands.length > 0 ? plural(task.requiredCommands.length, 'proof command') : 'Manual proof'}
                </span>
                <wbr />
                {task.allowedPaths.some((path) => path !== '**') ? (
                  <span>
                    <code className="td-row-fence">{task.allowedPaths.filter((path) => path !== '**')[0]}</code>
                  </span>
                ) : null}
                <span className="whitespace-nowrap">rev {task.revision}</span>
              </p>
            </div>
            <div className="td-row-meta">
              <ModelChips requirement={task.modelRequirement} max={1} />
              <StatusTag kind="task" status={workStatus} />
              <a
                href={`/projects/${slug}/quests/${task.id}/brief`}
                className="td-row-link"
                title="Download the saved brief (Markdown)"
                aria-label={`Download the saved brief for ${task.title} (Markdown)`}
              >
                <Icon name="list" size={12} />
                Brief
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
