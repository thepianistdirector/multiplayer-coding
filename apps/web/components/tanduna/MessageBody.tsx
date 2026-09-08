import Link from 'next/link';
import { Fragment } from 'react';
import type { MessageMention } from '@multiplayer/server';

const CANONICAL_USERNAME = /^[a-z][a-z0-9_]{2,23}$/;

/** Links only saved server-resolved occurrences; all authored text stays literal. */
export function MessageBody({
  body,
  mentions = [],
}: {
  body: string;
  mentions?: readonly MessageMention[] | undefined;
}) {
  let previousEnd = 0;
  for (const mention of mentions) {
    // A stale or malformed projection must not cut, replace or misdirect text.
    if (
      !Number.isSafeInteger(mention.start) ||
      !Number.isSafeInteger(mention.end) ||
      mention.start < previousEnd ||
      mention.end <= mention.start ||
      mention.end > body.length ||
      typeof mention.userId !== 'string' ||
      !mention.userId.trim() ||
      mention.userId.length > 300 ||
      mention.userId.includes('\0') ||
      !CANONICAL_USERNAME.test(mention.username) ||
      body.slice(mention.start, mention.end).toLowerCase() !== `@${mention.username}`
    ) {
      return <>{body}</>;
    }
    previousEnd = mention.end;
  }

  let cursor = 0;
  return (
    <>
      {mentions.map((mention) => {
        const before = body.slice(cursor, mention.start);
        const label = body.slice(mention.start, mention.end);
        cursor = mention.end;
        return (
          <Fragment key={`${mention.start}:${mention.userId}`}>
            {before}
            <Link className="td-link" href={`/u/${encodeURIComponent(mention.username)}?userId=${encodeURIComponent(mention.userId)}`} prefetch={false}>
              {label}
            </Link>
          </Fragment>
        );
      })}
      {body.slice(cursor)}
    </>
  );
}
