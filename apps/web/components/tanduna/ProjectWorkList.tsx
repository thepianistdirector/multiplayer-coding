import { taskWorkStatus } from '../../lib/task-work-status';
import { TaskPublicationStatus } from './TaskPublicationStatus';
import Link from 'next/link';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { ModelChips } from './TaskModel';
import { StatusDot, StatusTag, Tag } from './Tag';
import { humanize, isOpenTask, plural } from './labels';
import type { PullSummary, ReleaseSummary, TaskSummary } from '../../lib/scoped';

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

const UNDERWAY = new Set(['CLAIMED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW']);

/** Counts over every saved task; pass the full list so closed work is known too. */
export function taskReadiness(tasks: readonly TaskSummary[]): TaskReadiness {
  const counts = { ready: 0, underway: 0, backlog: 0, unpublished: 0, closed: 0, open: 0 };
  for (const task of tasks) {
    if (!isOpenTask(task.status)) {
      counts.closed += 1;
      continue;
    }
    counts.open += 1;
    if (task.publication?.state === 'DRAFT' || task.publication?.state === 'SUBMITTED') counts.unpublished += 1;
    else if (task.status === 'READY') counts.ready += 1;
    else if (UNDERWAY.has(task.status)) counts.underway += 1;
    else counts.backlog += 1;
  }
  return counts;
}

const PLANNED_WAIT = 'claim a planned quest to take it on.';

/**
 * One instruction that matches the saved state. Execution and delivery wording
 * appears only when a task is READY; underway tasks are named as taken; backlog
 * tasks are named as plans; a project with nothing open says so.
 */
export function readinessHelp(r: TaskReadiness): string {
  if (r.open === 0) {
    return r.closed > 0
      ? 'Every quest is done or cancelled.'
      : 'No quests yet.';
  }
  if (r.ready > 0) {
    const rest = [
      r.underway > 0 ? `${plural(r.underway, 'quest is', 'quests are')} claimed or underway` : null,
      r.backlog > 0 ? `${plural(r.backlog, 'more quest waits', 'more quests wait')} in the backlog` : null,
      r.unpublished > 0 ? `${plural(r.unpublished, 'quest awaits', 'quests await')} publication` : null,
    ].filter((part): part is string => part !== null);
    return `${plural(r.ready, 'quest is', 'quests are')} ready. Open one and deliver through the repository.${rest.length > 0 ? ` ${rest.join('; ')}.` : ''}`;
  }
  const unpublished = r.unpublished > 0
    ? `${plural(r.unpublished, 'quest awaits', 'quests await')} publication and cannot be claimed.`
    : '';
  if (r.underway > 0) {
    const planned = r.backlog > 0
      ? `${plural(r.backlog, 'planned quest waits', 'planned quests wait')} in the backlog; ${PLANNED_WAIT}`
      : r.unpublished > 0 ? '' : 'Nothing else is planned yet.';
    return [`${plural(r.underway, 'quest is', 'quests are')} claimed or underway.`, planned, unpublished].filter(Boolean).join(' ');
  }
  if (r.backlog === 0) return unpublished;
  return `${r.unpublished > 0 ? 'Published or legacy plans wait in the backlog.' : 'Every open quest is still in the backlog.'} ${PLANNED_WAIT}${unpublished ? ` ${unpublished}` : ''}`;
}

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
 * The one step a member can take from the saved counts, with the list view that
 * shows exactly the work the label names. Available work (Ready, then planned
 * Backlog) preselects the existing `available=1` filter; underway, unpublished
 * and the plain fallback open the open-task list, which contains that work.
 */
function readinessStep(r: TaskReadiness): { label: string; available: boolean } {
  if (r.ready > 0) return { label: 'Pick a Ready quest', available: true };
  if (r.underway > 0) return { label: 'See quests underway', available: false };
  if (r.backlog > 0) return { label: 'Review planned quests', available: true };
  if (r.unpublished > 0) return { label: 'See unpublished quests', available: false };
  return { label: 'See quests', available: false };
}

/** Label for the one link to the task list, matching what a member can actually do there. */
export function readinessAction(r: TaskReadiness): string {
  return readinessStep(r).label;
}

/** The same step with its destination; label and filter are chosen together. */
export function readinessLink(r: TaskReadiness, base: string): { label: string; href: string } {
  const step = readinessStep(r);
  return { label: step.label, href: step.available ? `${base}?available=1` : base };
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
              <Link href={`/p/${slug}/tasks/${task.id}`} className="td-row-title">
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
        );
      })}
    </ul>
  );
}

export function pullStateTone(state: string): 'success' | 'danger' | 'muted' | 'info' {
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
