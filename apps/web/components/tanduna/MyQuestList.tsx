import Link from 'next/link';
import { CLAIM_LASTS_MS } from '@multiplayer/domain';
import { StatusTag, Tag } from './Tag';
import { formatDate, formatMoment } from './labels';
import type { MyQuestRow, QuestPullSummary } from '../../lib/my-quests';

/** Lead with the newest pull, and keep earlier verdicts next to the quest they belong to. */
export function MyQuestList({ rows }: { rows: MyQuestRow[] }) {
  const now = Date.now();
  const display = rows.map((row) => ({ row, reminder: claimWindow(row, now) }));
  // A claim needing attention should not be buried behind more recent work.
  display.sort((a, b) => {
    if (a.reminder?.urgent && b.reminder?.urgent) return a.reminder.deadline - b.reminder.deadline;
    return Number(Boolean(b.reminder?.urgent)) - Number(Boolean(a.reminder?.urgent));
  });
  return (
    <ul className="td-list">
      {display.map(({ row, reminder }) => (
        <li key={row.taskId} className="td-row">
          <div className="td-row-main">
            <Link href={`/projects/${row.projectSlug}/quests/${row.taskId}`} className="td-row-title">
              {row.title}
            </Link>
            <p className="td-row-sub">
              {row.projectName} · <span className="inline-block">claimed {formatDate(row.claimedAt)}</span>
            </p>
            {reminder ? <ClaimWindow {...reminder} /> : null}
          </div>
          <div className="td-row-meta">
            <StatusTag kind="task" status={row.status} />
            <Pulls pulls={row.pulls} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const REMIND_BEFORE_MS = 12 * 60 * 60 * 1000;

function claimWindow(row: MyQuestRow, now: number) {
  if (row.status !== 'CLAIMED') return null;
  const deadline = row.claimedAt + CLAIM_LASTS_MS;
  if (now < deadline - REMIND_BEFORE_MS) return null;

  // The list can be partial. It cannot tell us whose GitHub identity owns a pull.
  const elapsed = now >= deadline;
  const urgent = !elapsed && row.pulls !== 'unavailable' && row.pulls.every((pull) => pull.state === 'closed');
  return { deadline, elapsed, urgent };
}

function ClaimWindow({ deadline, elapsed, urgent }: NonNullable<ReturnType<typeof claimWindow>>) {
  return (
    <p className="td-claim-window" data-urgent={urgent}>
      <strong>
        {elapsed ? '48 hours have passed.' : (
          <>Claim deadline · <time dateTime={new Date(deadline).toISOString()}>{formatMoment(deadline)}</time></>
        )}
      </strong>{' '}
      {urgent
        ? 'To keep this claim, link your own open or merged pull request by then.'
        : 'Only your own open or merged pull request keeps this claim.'}
    </p>
  );
}

function Pulls({ pulls }: { pulls: MyQuestRow['pulls'] }) {
  if (pulls === 'unavailable') return <span>Pull requests could not be read</span>;
  const [newest, ...earlier] = pulls;
  if (!newest) return <span>No pull request yet</span>;
  if (!earlier.length) return <PullCell pull={newest} />;
  return (
    <div className="td-pull-history">
      <PullCell pull={newest} />
      <details>
        <summary>{earlier.length} earlier pull {earlier.length === 1 ? 'request' : 'requests'}</summary>
        {earlier.map((pull) => <PullCell key={pull.htmlUrl} pull={pull} />)}
      </details>
    </div>
  );
}

function PullCell({ pull }: { pull: QuestPullSummary }) {
  return (
    <span className="td-pull-line">
      <a href={pull.htmlUrl} className="td-link font-mono text-[12px]" target="_blank" rel="noreferrer">
        PR #{pull.number}
        {pull.state === 'open' ? '' : ` · ${pull.state}`}
      </a>
      <Tag tone={pull.verdict.tone}>{pull.verdict.label}</Tag>
    </span>
  );
}
