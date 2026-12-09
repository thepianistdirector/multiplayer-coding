import Link from 'next/link';
import type { ReviewQueueItem } from '@multiplayer/server';
import { reviewHref, waitedFor } from '../../lib/review-queue';
import { Empty } from './Empty';
import { Group } from './LocationBar';
import { Tag } from './Tag';

/** Maintainers only: pull requests that passed the Gauntlet on their current head, longest wait first. */
export function ReviewQueue({ slug, items, now }: { slug: string; items: readonly ReviewQueueItem[]; now: number }) {
  return (
    <Group id="review-queue-title" title="Ready for review" count={items.length}>
      {items.length > 0 ? (
        <ul className="td-list">
          {items.map((item) => (
            <li key={`${item.taskId}-${item.pullNumber}`} className="td-row">
              <div className="td-row-main">
                <a href={reviewHref(item.htmlUrl)} className="td-row-title" target="_blank" rel="noreferrer">
                  #{item.pullNumber} {item.title}
                </a>
                <p className="td-row-sub">
                  <Link href={`/projects/${slug}/tasks/${item.taskId}`} className="td-link">
                    {item.questTitle}
                  </Link>
                  {item.authorLogin ? <> · @{item.authorLogin}</> : null}
                  {item.changedLines !== null ? (
                    <>
                      {' '}
                      · {item.changedLines}
                      {item.budget !== null ? ` / ${item.budget}` : ''} lines
                    </>
                  ) : null}
                </p>
              </div>
              <div className="td-row-meta">
                <Tag tone="success">Gauntlet passed</Tag>
                <span className="text-[12px] text-[var(--text-muted)]">waiting {waitedFor(item.passedAt, now)}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty align="start" title="Nothing waits for review." body="Pull requests appear here once the Gauntlet passes them." />
      )}
    </Group>
  );
}
