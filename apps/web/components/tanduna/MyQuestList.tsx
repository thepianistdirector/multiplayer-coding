import Link from 'next/link';
import { StatusTag, Tag } from './Tag';
import { formatDate } from './labels';
import type { MyQuestRow, QuestPullSummary } from '../../lib/my-quests';

/** Lead with the newest pull, and keep earlier verdicts next to the quest they belong to. */
export function MyQuestList({ rows }: { rows: MyQuestRow[] }) {
  return (
    <ul className="td-list">
      {rows.map((row) => (
        <li key={row.taskId} className="td-row">
          <div className="td-row-main">
            <Link href={`/projects/${row.projectSlug}/quests/${row.taskId}`} className="td-row-title">
              {row.title}
            </Link>
            <p className="td-row-sub">
              {row.projectName} · claimed {formatDate(row.claimedAt)}
            </p>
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
