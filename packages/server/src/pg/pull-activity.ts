import type { PullActivity } from '../gauntlet.js';

// Alias p is a row of gauntlet_pulls. Use the same requirement as the maintainer queue.
// A pass is offered for review only while it can be trusted: judged on the current head, answering the
// latest request (a failed or unfinished refresh leaves evaluated_seq behind), with its check run
// confirmed by GitHub on that same head. The "Ready for review" notice waits for the same conditions
// (migration 0087). check_run_sha is only compared here; no reader is ever sent it.
export const REVIEWABLE_HEAD =
  "p.status = 'PASSED' AND p.pull_state = 'open' AND NOT p.draft AND p.evaluated_sha = p.head_sha" +
  " AND p.evaluated_seq >= p.request_seq AND p.publish_state = 'PUBLISHED' AND p.check_run_sha = p.head_sha";

// One row per provider, repository and PR (0059). Count before limiting the details.
export const PULL_ACTIVITY_COLUMNS = `
  count(*) AS linked_total,
  count(*) FILTER (WHERE p.pull_state='open') AS linked_open,
  count(*) FILTER (WHERE p.pull_state='open' AND p.draft) AS linked_drafts,
  count(*) FILTER (WHERE p.pull_state='merged') AS linked_merged,
  count(*) FILTER (WHERE p.pull_state='closed') AS linked_closed,
  count(DISTINCT lower(NULLIF(btrim(p.author_login),''))) AS linked_authors,
  count(*) FILTER (WHERE NULLIF(btrim(p.author_login),'') IS NULL) AS linked_unknown_authors,
  count(*) FILTER (WHERE p.pull_state='open' AND p.status='PASSED' AND p.evaluated_sha=p.head_sha) AS linked_passed,
  count(*) FILTER (WHERE p.pull_state='open' AND p.status='BOUNCED' AND p.evaluated_sha=p.head_sha) AS linked_bounced,
  count(*) FILTER (WHERE ${REVIEWABLE_HEAD}) AS linked_reviewable,
  min(COALESCE(p.passed_at,p.evaluated_at)) FILTER (WHERE ${REVIEWABLE_HEAD}) AS linked_oldest_pass,
  count(*) FILTER (WHERE p.evaluated_sha=p.head_sha AND p.status IS NOT NULL
    AND p.checks @> '[{"key":"ci","status":"pass"}]'::jsonb) AS linked_ci_passed`;

export function readPullActivity(row: Record<string, unknown>): PullActivity {
  return {
    total: Number(row.linked_total),
    open: Number(row.linked_open),
    drafts: Number(row.linked_drafts),
    merged: Number(row.linked_merged),
    closed: Number(row.linked_closed),
    authors: Number(row.linked_authors),
    unknownAuthors: Number(row.linked_unknown_authors),
    openPassed: Number(row.linked_passed),
    openBounced: Number(row.linked_bounced),
    reviewable: Number(row.linked_reviewable),
    oldestPass: row.linked_oldest_pass == null ? null : Number(row.linked_oldest_pass),
    ciPassed: Number(row.linked_ci_passed),
  };
}
