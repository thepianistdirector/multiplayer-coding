import Link from 'next/link';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { ModelChips } from './TaskModel';
import { StatusDot, StatusTag, Tag } from './Tag';
import { humanize, isOpenTask, plural } from './labels';
import type { PullSummary, ReleaseSummary, TaskSummary } from '../../lib/scoped';

/**
 * What a contributor can do with the saved tasks, from the one fact the task
 * summary carries: status. A task is ready for work only when a maintainer has
 * marked it READY; BACKLOG is a plan. Nothing here reads a repository, a license
 * or a slug: a public repository elsewhere does not make a saved task ready, and
 * the brief itself states whether its repository and scope are configured.
 */
export type TaskReadiness = {
  /** Tasks a maintainer marked READY: work may start once the brief names its repository and scope. */
  ready: number;
  /** Tasks already claimed, in progress, blocked or in review: taken, not open to a new contributor. */
  underway: number;
  /** Planned tasks not yet marked ready. */
  backlog: number;
  /** Done or cancelled. */
  closed: number;
  /** Every task that is not closed. */
  open: number;
};

const UNDERWAY = new Set(['CLAIMED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW']);

/** Counts over every saved task; pass the full list so closed work is known too. */
export function taskReadiness(tasks: readonly TaskSummary[]): TaskReadiness {
  const counts = { ready: 0, underway: 0, backlog: 0, closed: 0, open: 0 };
  for (const task of tasks) {
    if (!isOpenTask(task.status)) {
      counts.closed += 1;
      continue;
    }
    counts.open += 1;
    if (task.status === 'READY') counts.ready += 1;
    else if (UNDERWAY.has(task.status)) counts.underway += 1;
    else counts.backlog += 1;
  }
  return counts;
}

const PLANNED_WAIT = 'work on a planned task starts when a maintainer marks it Ready and provides its repository and scope.';

/**
 * One instruction that matches the saved state. Execution and delivery wording
 * appears only when a task is READY; underway tasks are named as taken; backlog
 * tasks are named as plans; a project with nothing open says so.
 */
export function readinessHelp(r: TaskReadiness): string {
  if (r.open === 0) {
    return r.closed > 0
      ? 'Every saved task is done or cancelled; nothing is open. New tasks appear when a maintainer creates them from approved proposals.'
      : 'No tasks saved yet. They appear when a maintainer creates them from approved proposals.';
  }
  if (r.ready > 0) {
    const rest = [
      r.underway > 0 ? `${plural(r.underway, 'task is', 'tasks are')} already underway` : null,
      r.backlog > 0 ? `${plural(r.backlog, 'more task waits', 'more tasks wait')} in the backlog` : null,
    ].filter((part): part is string => part !== null);
    return `${plural(r.ready, 'task is', 'tasks are')} marked Ready by a maintainer. Open one, check that its brief names the repository and scope, then deliver through that repository for the maintainer’s review. A brief reserves nothing.${rest.length > 0 ? ` ${rest.join('; ')}.` : ''}`;
  }
  if (r.underway > 0) {
    return `${plural(r.underway, 'task is', 'tasks are')} underway and none is open to a new contributor right now. ${
      r.backlog > 0
        ? `${plural(r.backlog, 'planned task waits', 'planned tasks wait')} in the backlog; ${PLANNED_WAIT}`
        : 'Nothing further is planned yet.'
    }`;
  }
  return `Every open task is still in the backlog. Review the plan and the saved briefs now; ${PLANNED_WAIT}`;
}

/** Short state line for a footnote: counts by state, or the reason nothing can be picked. */
export function readinessSummary(r: TaskReadiness): string {
  if (r.open === 0) return r.closed > 0 ? 'Nothing open; all saved tasks are done or cancelled.' : 'No tasks saved yet.';
  const parts = [
    r.ready > 0 ? `${r.ready} Ready` : null,
    r.underway > 0 ? `${r.underway} underway` : null,
    r.backlog > 0 ? `${r.backlog} planned` : null,
  ].filter((part): part is string => part !== null);
  if (r.ready === 0 && r.underway === 0) return 'All planned; none marked Ready yet.';
  return `${parts.join(', ')}.${r.ready === 0 ? ' None open to a new contributor.' : ''}`;
}

/** Label for the one link to the task list, matching what a member can actually do there. */
export function readinessAction(r: TaskReadiness): string {
  if (r.ready > 0) return 'Pick a Ready task';
  if (r.underway > 0) return 'See tasks underway';
  if (r.backlog > 0) return 'Review planned tasks';
  return 'See tasks';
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
      {tasks.map((task) => (
        <li key={task.id} className="td-row">
          <StatusDot kind="task" status={task.status} />
          <div className="td-row-main">
            <Link href={`/p/${slug}/tasks/${task.id}`} className="td-row-title">
              {task.title}
            </Link>
            <p className="td-row-facts">
              {task.claim ? (
                <span className="td-row-claim">
                  <Avatar name={task.claim.displayName} />
                  {task.claim.displayName}
                </span>
              ) : null}
              <span>
                {task.acceptanceCriteria.length > 0
                  ? plural(task.acceptanceCriteria.length, 'criterion', 'criteria')
                  : 'No acceptance criteria'}
              </span>
              <span>rev {task.revision}</span>
            </p>
          </div>
          <div className="td-row-meta">
            <ModelChips requirement={task.modelRequirement} max={1} />
            <StatusTag kind="task" status={task.status} />
            <a
              href={`/p/${slug}/tasks/${task.id}/brief`}
              className="td-row-link"
              title="Download the saved brief (Markdown)"
              aria-label={`Download the saved brief for ${task.title} (Markdown)`}
            >
              <Icon name="list" size={12} />
              Brief
            </a>
          </div>
        </li>
      ))}
    </ul>
  );
}

function pullStateTone(state: string): 'success' | 'danger' | 'muted' | 'info' {
  switch (state.toUpperCase()) {
    case 'MERGED':
      return 'success';
    case 'CLOSED':
      return 'danger';
    case 'OPEN':
      return 'info';
    default:
      return 'muted';
  }
}

export function ProjectWorkListPulls({
  slug,
  repositoryPathId,
  pulls,
}: {
  slug: string;
  repositoryPathId: string;
  pulls: PullSummary[];
}) {
  return (
    <ul className="td-list">
      {pulls.map((pull) => (
        <li key={pull.id} className="td-row">
          <Icon name="pull" className="shrink-0 text-[var(--text-muted)]" />
          <div className="td-row-main">
            <Link href={`/p/${slug}/pulls/${repositoryPathId}/${pull.number}`} className="td-row-title">
              #{pull.number} {pull.title}
            </Link>
            {pull.htmlUrl ? (
              <p className="td-row-facts">
                <span>Review and merge stay on GitHub</span>
              </p>
            ) : null}
          </div>
          <div className="td-row-meta">
            <Tag tone={pull.draft ? 'accent' : 'neutral'}>{pull.draft ? 'Draft' : 'Ready'}</Tag>
            <Tag tone={pullStateTone(pull.state)}>{humanize(pull.state)}</Tag>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ProjectWorkListReleases({ slug, releases }: { slug: string; releases: ReleaseSummary[] }) {
  return (
    <ul className="td-list">
      {releases.map((release) => (
        <li key={release.id} className="td-row">
          <Icon name="tag" className="shrink-0 text-[var(--text-muted)]" />
          <div className="td-row-main">
            <Link href={`/projects/${slug}/releases/${release.id}`} className="td-row-title">
              {release.title}
            </Link>
            {release.body ? <p className="td-row-sub">{release.body}</p> : null}
          </div>
          <div className="td-row-meta">
            <span className="font-mono">{release.tag}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
