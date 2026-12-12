import type { PullActivity } from '@multiplayer/server';
import { waitedFor } from '../../lib/review-queue';
import { plural } from './labels';
import styles from './PullSummary.module.css';

/** The same current-head counts at both levels. Only quests list individual pull requests. */
export function PullSummary({ activity: a, shown, asOf }: { activity: PullActivity; shown?: number; asOf: number | null }) {
  return (
    <div className={styles.activity}>
      <ul className={styles.breakdown} aria-label="Linked pull requests">
        <li>{a.open} open{a.drafts ? <span> · {plural(a.drafts, 'draft')}</span> : null}</li>
        <li>{a.merged} merged</li>
        <li>{a.closed} closed without merge</li>
      </ul>
      {a.openPassed > 0 ? (
        <p>
          {plural(a.openPassed, 'open PR')} passed the Gauntlet.
          {a.reviewable === 0 && a.openPassed <= a.drafts ? ' Only drafts passed. No PR is ready for review.' : null}
        </p>
      ) : null}
      {a.reviewable ? (
        <p className={styles.waiting}>
          <b>{a.reviewable} awaiting review</b>
          {a.oldestPass !== null && asOf !== null ? ` · ${a.reviewable > 1 ? 'oldest ' : ''}${waitedFor(a.oldestPass, asOf)}` : null}
        </p>
      ) : null}
      <p>
        {a.authors ? plural(a.authors, 'GitHub author') : 'Authors unavailable'}
        {a.authors > 0 && a.unknownAuthors > 0 ? ` · Author unavailable for ${plural(a.unknownAuthors, 'PR')}` : null}
      </p>
      <p>{a.ciPassed ? `${plural(a.ciPassed, 'PR')} with a reported CI pass.` : 'No CI passes reported.'} Proof commands unverified.</p>
      <p>Model and token usage not reported.</p>
      {shown !== undefined && shown < a.total ? (
        <p>Showing {shown} of {a.total}. Open first, then most recently updated.</p>
      ) : null}
    </div>
  );
}
