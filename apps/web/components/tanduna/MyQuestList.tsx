import Link from 'next/link';
import { StatusTag, Tag } from './Tag';
import { formatDate } from './labels';
import type { MyQuestRow } from '../../lib/my-quests';

/** The quests a person holds or held, each with its newest pull request and verdict. */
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
            <PullCell pull={row.pull} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function PullCell({ pull }: { pull: MyQuestRow['pull'] }) {
  if (pull === 'unavailable') return <span className="text-[12px] text-[var(--text-muted)]">Pull requests could not be read</span>;
  if (!pull) return <span className="text-[12px] text-[var(--text-muted)]">No pull request yet</span>;
  return (
    <>
      <a href={pull.htmlUrl} className="td-link font-mono text-[12px]" target="_blank" rel="noreferrer">
        PR #{pull.number}
        {pull.state === 'open' ? '' : ` · ${pull.state}`}
      </a>
      <Tag tone={pull.verdict.tone}>{pull.verdict.label}</Tag>
    </>
  );
}
