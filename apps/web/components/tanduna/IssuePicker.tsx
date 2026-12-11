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
    <section aria-labelledby="pick-issue" className="td-box mt-6 grid max-w-3xl gap-4">
      <div className="td-group-head"><h2 id="pick-issue">Pick an issue from {repository}</h2></div>
      {problem ? <p role="alert" className="td-notice" data-tone="danger">{problem}</p> : null}
      <form action={base} method="get" className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-0 flex-1 gap-2">
          <label className="td-label" htmlFor="issue-reference">Issue number or link</label>
          <input id="issue-reference" name="issue" required maxLength={300} autoComplete="off" className="td-input w-full" />
        </div>
        <button type="submit" className="td-btn td-btn-primary">Use this issue</button>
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
      {/* Only the latest page is read, and pull requests share it, so an empty list does not mean there are none. */}
      {issues?.length === 0 ? <p className="td-more !mt-0">No recent open issues to list. Enter a number or link above.</p> : null}
      <p><Link href={base} className="td-btn td-btn-ghost">Write it myself</Link></p>
    </section>
  );
}
