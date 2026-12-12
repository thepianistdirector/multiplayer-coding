import type { GauntletCheck } from '@multiplayer/domain';
import type { ReviewQueueItem } from '@multiplayer/server';
import styles from './PullChecks.module.css';

type Evidence = ReviewQueueItem['evidence'];
type Metadata = Pick<ReviewQueueItem, 'authorLogin' | 'changedLines' | 'budget'>;
const keys = ['link', 'claim', 'fence', 'size', 'ci'] as const;
export const checkLabel: Record<GauntletCheck['key'], string> = { link: 'Link', claim: 'Claim', fence: 'Fence', size: 'Size', ci: 'CI' };
const outcomes: Record<GauntletCheck['status'], string> = {
  pass: 'Passed', fail: 'Failed', pending: 'Pending', skip: 'Skipped', warn: 'Warning',
};

export function sizeAtCheck({ changedLines, budget }: Metadata, separator = 'of'): string {
  if (changedLines === null) return budget === null ? 'Size unavailable' : `Size unavailable · ${budget}-line budget at check`;
  if (budget === null) return `${changedLines} ${changedLines === 1 ? 'line' : 'lines'} at check · Budget unavailable`;
  return `${changedLines} ${separator} ${budget} ${budget === 1 ? 'line' : 'lines'} at check`;
}

export function deliveryLabel(state: Evidence['publishState']): string {
  switch (state) {
    case 'PUBLISHED': return 'On GitHub';
    case 'FAILED': return 'Not on GitHub yet: retrying';
    case 'PENDING': return 'Sending to GitHub';
    default: return 'Not sent to GitHub';
  }
}

function outcome(evidence: Evidence, key: GauntletCheck['key']) {
  const status = evidence.checks.find((check) => check.key === key)?.status;
  if (key === 'ci' && status === 'skip') return 'Not reported';
  return status ? outcomes[status] : 'Unavailable';
}

/** Presentation only. A missing detail or a skipped check never changes the saved verdict. */
function complete(evidence: Evidence, meta: Metadata) {
  return Boolean(meta.authorLogin?.trim()) && meta.changedLines !== null && meta.budget !== null &&
    keys.every((key) => evidence.checks.some((check) => check.key === key && check.status !== 'skip'));
}

export function completePass(evidence: Evidence, meta: Metadata) {
  return evidence.publishState === 'PUBLISHED' && complete(evidence, meta) &&
    keys.every((key) => evidence.checks.find((check) => check.key === key)?.status === 'pass');
}

export function PullChecks({ number, evidence, metadata, current = true, queue = false }: {
  number: number;
  evidence: Evidence;
  metadata: Metadata;
  current?: boolean;
  queue?: boolean;
}) {
  const partial = current && !complete(evidence, metadata);
  const sizeWarning = current && evidence.checks.some((check) => check.key === 'size' && check.status === 'warn');
  return (
    <details className={styles.checks} data-coverage={!current ? 'none' : partial ? 'partial' : 'complete'}>
      <summary>
        Check details<span className="sr-only"> for PR #{number}</span>
        <code>{evidence.headSha.slice(0, 8)}</code>
        {!current ? <span>No result for this head</span> : null}
        {sizeWarning ? <strong>Size warning</strong> : null}
        {partial ? <span>Partial details</span> : null}
      </summary>
      <div className={styles.body}>
        <p>{current ? 'Checked PR head' : 'PR head'} <code>{evidence.headSha}</code></p>
        {queue && current ? <p>{deliveryLabel(evidence.publishState)}</p> : null}
        {current ? (
          <dl>
            {keys.map((key) => (
              <div key={key}>
                <dt>{checkLabel[key]}</dt><dd>{outcome(evidence, key)}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <p>Check proof commands, model and independent reviews on GitHub. The Gauntlet does not verify them.</p>
      </div>
    </details>
  );
}
