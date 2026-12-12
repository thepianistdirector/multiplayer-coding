import Link from 'next/link';
import type { ReviewQueueItem } from '@multiplayer/server';
import { REVIEW_QUEUE_LIMIT, waitedFor } from '../../lib/review-queue';
import { ContentTitle } from './LocationBar';
import { Empty } from './Empty';
import { Tag } from './Tag';

function sizeAtCheck({ changedLines, budget }: ReviewQueueItem): string {
  if (changedLines === null) return budget === null ? 'Size unavailable' : `Size unavailable · ${budget}-line budget at check`;
  if (budget === null) return `${changedLines} ${changedLines === 1 ? 'line' : 'lines'} at check · Budget unavailable`;
  return `${changedLines} of ${budget} ${budget === 1 ? 'line' : 'lines'} at check`;
}

/** The page has already authorized the actor and selected the matching rows in PostgreSQL. */
export function ReviewQueue({ items, projectSlug, total }: { items: ReviewQueueItem[]; projectSlug?: string; total?: number | null }) {
  const now = Date.now();
  const all = projectSlug === undefined;
  const capped = items.length === REVIEW_QUEUE_LIMIT;
  // A project queue is a subset. Its heading must never inherit the global total.
  const count = !capped ? items.length : all && total != null && total >= items.length ? total : undefined;
  const description = count === undefined
    ? `Showing the first ${items.length} pull requests that passed the Gauntlet, oldest first.`
    : count > items.length
      ? `Showing the first ${items.length} of ${count} pull requests that passed the Gauntlet, oldest first.`
      : 'Pull requests that passed the Gauntlet, oldest first.';
  return (
    <main className="td-content">
      <ContentTitle
        title="Review"
        {...(count !== undefined ? { count } : {})}
        sub={description}
        actions={all ? null : <Link className="td-btn" href="/review">All projects</Link>}
      />
      {items.length > 0 ? (
        <ul className="td-list td-review-list mt-4">
          {items.map((item) => (
            <li key={item.htmlUrl} className="td-row">
              <div className="td-row-main">
                <h2 className="td-row-title">{`${item.title} #${item.pullNumber}`}</h2>
                <p className="td-row-sub !line-clamp-none">
                  {all ? (
                    <>
                      <Link className="td-link" href={`/projects/${item.projectSlug}/review`}>{item.projectName}</Link>
                      {' · '}
                    </>
                  ) : null}
                  <Link href={`/projects/${item.projectSlug}/quests/${item.taskId}`} className="td-link">
                    {item.questTitle}
                  </Link>
                  {` · ${item.authorLogin?.trim() ? '@' + item.authorLogin.trim() : 'Author unavailable'} · ${sizeAtCheck(item)}`}
                </p>
              </div>
              <div className="td-row-meta">
                <Tag tone="success">Gauntlet passed</Tag>
                <span className="text-[12px] text-[var(--text-muted)]">{`waiting ${waitedFor(item.passedAt, now)}`}</span>
                <a href={`${item.htmlUrl}/files`} className="td-btn td-btn-primary" target="_blank" rel="noreferrer">
                  Review files<span className="sr-only"> for {item.title} #{item.pullNumber} on GitHub</span>
                </a>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          align="start"
          title="Nothing waits for review."
          actions={all ? (
            <Link href="/me" className="td-btn">Back to Home</Link>
          ) : (
            <Link href={`/projects/${projectSlug}/quests`} className="td-btn">View project quests</Link>
          )}
          body="Open pull requests appear here when they pass the Gauntlet and are ready for a maintainer."
        />
      )}
    </main>
  );
}
