import Link from 'next/link';
import type { ReviewQueueItem } from '@multiplayer/server';
import { nextPageHref, waitedFor } from '../../lib/review-queue';
import { ContentTitle } from './LocationBar';
import { Empty } from './Empty';
import { completePass, PullChecks, sizeAtCheck } from './PullChecks';
import { Tag } from './Tag';

const PASSED = 'pull requests that passed the Gauntlet, oldest first.';

/**
 * The page has already authorized the actor and selected the matching rows in PostgreSQL.
 * `later` marks a page after the first; `nextCursor` is where the following page starts, null on the last one.
 */
export function ReviewQueue({
  items,
  projectSlug,
  total,
  nextCursor = null,
  later = false,
}: {
  items: ReviewQueueItem[];
  projectSlug?: string;
  total?: number | null;
  nextCursor?: string | null;
  later?: boolean;
}) {
  const now = Date.now();
  const all = projectSlug === undefined;
  const first = all ? '/review' : `/projects/${projectSlug}/review`;
  const next = nextPageHref(first, nextCursor);
  const partial = later || next !== null;
  // A project queue is a subset. Its heading must never inherit the global total.
  const count = !partial ? items.length : all && total != null && total >= items.length ? total : undefined;
  const shown = later ? `${items.length} more` : `the first ${items.length}`;
  const description = items.length === 0 || (count !== undefined && count <= items.length)
    ? 'Pull requests that passed the Gauntlet, oldest first.'
    : count === undefined
      ? `Showing ${shown} ${PASSED}`
      : `Showing ${shown} of ${count} ${PASSED}`;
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
                <PullChecks number={item.pullNumber} evidence={item.evidence} metadata={item} queue />
              </div>
              <div className="td-row-meta">
                <Tag tone={completePass(item.evidence, item) ? 'success' : 'neutral'}>Gauntlet passed</Tag>
                <span className="text-[12px] text-[var(--text-muted)]">{`waiting ${waitedFor(item.passedAt, now)}`}</span>
                <a href={`${item.htmlUrl}/files`} className="td-btn td-btn-primary" target="_blank" rel="noreferrer">
                  Review files<span className="sr-only"> for {item.title} #{item.pullNumber} on GitHub</span>
                </a>
              </div>
            </li>
          ))}
        </ul>
      ) : later ? (
        <Empty
          align="start"
          title="Nothing more waits after this point."
          actions={<Link href={first} className="td-btn">Back to the oldest</Link>}
          body="The pull requests that followed were merged, closed or changed since the page before."
        />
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
      {items.length > 0 && partial ? (
        <nav aria-label="Review queue pages" className="td-form-actions mt-4">
          {later ? <Link href={first} className="td-btn">Back to the oldest</Link> : null}
          {next ? <Link href={next} className="td-btn">Next page</Link> : null}
        </nav>
      ) : null}
    </main>
  );
}
