'use client';

import Link from 'next/link';
import type { TaskReviewMessagePage } from '@multiplayer/server';

const linkStyle = 'underline underline-offset-4 hover:text-[var(--accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

export function TaskReviewMessages({ page, olderHref, latestHref, continuation = false }: {
  page: TaskReviewMessagePage | null;
  olderHref: string | null;
  latestHref: string;
  /** True when the page was read with a supplied cursor; an empty continuation keeps its way back. */
  continuation?: boolean;
}) {
  // Only an empty initial page disappears. An empty continuation is a valid
  // answer to a bookmarked or stale cursor, so the way back must survive: just
  // the existing page links, no box, heading or explanatory sentence.
  if (page !== null && page.items.length === 0) {
    if (!olderHref && !continuation) return null;
    return <nav aria-label="Quest review message pages" className="mb-6 flex flex-wrap gap-4 text-sm">
      <Link className={linkStyle} href={latestHref}>Latest</Link>
      {olderHref ? <Link className={linkStyle} href={olderHref}>Older</Link> : null}
    </nav>;
  }
  return <section aria-labelledby="task-review-messages-title" className="td-box mb-6 min-w-0" style={{ overflowWrap: 'anywhere' }}>
    <h2 id="task-review-messages-title" className="td-box-title">Quest review messages</h2>
    {page === null ? <div role="status" className="mt-3">
      <p>Could not load.</p>
      <a className={linkStyle} href={latestHref}>Retry</a>
    </div> : <>
      <ul className="mt-4 space-y-5">
        {page.items.map((item) => <li key={item.id} className="min-w-0 border-t border-[var(--border-subtle)] pt-3">
          <p className="text-sm">{item.projectName}</p>
          <h3 className="font-medium"><Link className={linkStyle} href={item.targetUrl}>{item.planTitle}</Link></h3>
          <p className="mt-1 font-medium">{item.status === 'CHANGES_REQUESTED' ? item.selfReview ? 'Self-review requested changes' : 'Changes requested' : 'Review could not complete'}</p>
          {item.fixture ? <p className="text-sm">Fixture result — no actual provider review.</p> : null}
          <p className="mt-2 whitespace-pre-wrap text-sm">{item.summary}</p>
          {item.findings.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{item.findings.map((finding, index) => <li key={index} className="whitespace-pre-wrap">{finding.severity === 'blocking' ? 'Required change' : 'Suggestion'}: {finding.detail}</li>)}</ul> : null}
          {item.findingCount > item.findings.length ? <p className="mt-1 text-sm">{item.findingCount} findings recorded. Open the saved review for all details.</p> : null}
          <p className="mt-2 text-sm">{item.nextStep}</p>
          <p className="mt-2 text-[12px]">{item.timestampLabel}: <time dateTime={new Date(item.timestamp).toISOString()}>{new Date(item.timestamp).toISOString().replace('T', ' ').slice(0, 16)} UTC</time></p>
          <p className="mt-2 text-sm"><Link className={linkStyle} href={item.targetUrl}>Open saved plan and review</Link></p>
        </li>)}
      </ul>
      <nav aria-label="Quest review message pages" className="mt-4 flex flex-wrap gap-4 text-sm">
        <Link className={linkStyle} href={latestHref}>Latest</Link>
        {olderHref ? <Link className={linkStyle} href={olderHref}>Older</Link> : null}
      </nav>
    </>}
  </section>;
}
