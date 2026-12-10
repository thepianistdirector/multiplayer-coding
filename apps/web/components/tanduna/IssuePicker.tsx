import type { RepositoryIssue } from '@multiplayer/server';
import Link from 'next/link';

/** Choose the issue a new quest starts from. Links and a GET form, so it works before any script loads. */
export function IssuePicker({ base, repository, issues, problem }: {
  /** The new-quest page's own path. */
  base: string;
  repository: string;
  /** Null when they could not be listed. */
  issues: RepositoryIssue[] | null;
  problem: string | null;
}) {
  return (
    <section aria-labelledby="pick-issue" className="mt-6 grid gap-4">
      <h2 id="pick-issue" className="td-h2">Pick an issue from {repository}</h2>
      {problem ? <p role="alert" className="td-notice" data-tone="danger">{problem}</p> : null}
      <form action={base} method="get" className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-0 flex-1 gap-2">
          <label className="td-label" htmlFor="issue-reference">Issue number or link</label>
          <input id="issue-reference" name="issue" required maxLength={300} autoComplete="off" className="td-input w-full" />
        </div>
        <button type="submit" className="td-btn">Use this issue</button>
      </form>
      {issues && issues.length > 0 ? (
        <ul className="td-list">
          {issues.map((issue) => (
            <li key={issue.number} className="td-row">
              {/* No prefetch: each of these pages reads GitHub. */}
              <Link href={`${base}?issue=${issue.number}`} prefetch={false} className="td-row-main td-row-title min-h-11 content-center">
                #{issue.number} {issue.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {issues?.length === 0 ? <p className="td-more !mt-0">No open issues in {repository}.</p> : null}
      <p><Link href={base} className="td-btn td-btn-ghost">Write it myself</Link></p>
    </section>
  );
}
