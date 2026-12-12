import type { PlanProgress } from '../../lib/plan-progress';
import { plural } from './labels';
import { formatPercent, progressPercent } from './ProjectProgress';
import styles from './PlanMeter.module.css';

/**
 * The plan meter: a campaign's progress in the unit Tanduna actually has, tasks.
 * Delivered work fills in mint, work in progress in a lighter tint, and the rest
 * of the plan stays as track. Where a funding site shows money raised against a
 * goal, this shows tasks delivered against the plan.
 *
 * With a positive `originalTotal` (the immutable task count the project admin
 * confirmed as the original plan) the primary percentage is delivered against that
 * count, labelled "Original plan", and may pass 100 as scope grows. That track
 * draws completed work only; when completed tasks outnumber the original count the
 * track scales to the completed count and a line marks where the original plan
 * ended. Active work stays in the text. Without an original plan the percentage is
 * delivered against the current scope, labelled "Current scope", and the track
 * shows completed and active segments as before. Geometry comes from exact counts.
 * No denominator at all means no percentage.
 */
export function PlanMeter({
  plan,
  size = 'md',
  caption = true,
  originalTotal = null,
}: {
  plan: PlanProgress;
  size?: 'sm' | 'md' | 'lg';
  caption?: boolean;
  /** Task count confirmed by the project admin as the original plan; null or absent when not set. */
  originalTotal?: number | null;
}) {
  const { done, active, total } = plan;
  const original = originalTotal !== null && originalTotal > 0 ? originalTotal : null;
  const label = total === 0 ? (original !== null ? 'No quests in current scope' : 'No current quests') : `${done} of ${plural(total, 'quest')} delivered`;
  // The confirmed original plan is a valid denominator even when the current scope is empty.
  const originalPercent = original !== null ? progressPercent(done, original) : null;
  const currentPercent = original === null ? progressPercent(done, total) : null;
  const percent = originalPercent ?? currentPercent;
  const percentLabel = originalPercent !== null ? 'Original plan' : 'Current scope';
  const over = original !== null && done > original;
  // Track geometry from exact counts. Original mode: completed against max(original, done).
  // Current mode: completed and active against the current total.
  const scale = original !== null ? Math.max(original, done) : total;
  const width = (count: number) => (scale > 0 ? `${(count / scale) * 100}%` : '0%');
  const max = original !== null ? Math.max(original, done) : Math.max(total, 1);
  const valueText =
    originalPercent !== null && original !== null
      ? `${plural(done, 'completed quest')} against an original reference of ${plural(original, 'quest')}, ${formatPercent(originalPercent)}; ${label}`
      : percent !== null
        ? `${label}, ${formatPercent(percent)}`
        : label;
  return (
    <div className={styles.meter} data-size={size}>
      <div
        className={styles.track}
        data-over={over ? 'true' : 'false'}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(done, max)}
        aria-valuetext={valueText}
        aria-label="Plan progress"
      >
        {done > 0 ? <span className={styles.done} style={{ width: width(done) }} /> : null}
        {original === null && active > 0 ? <span className={styles.active} style={{ width: width(active) }} /> : null}
        {over && original !== null ? <span className={styles.marker} style={{ left: width(original) }} aria-hidden="true" /> : null}
      </div>
      {caption ? (
        <p className={styles.caption}>
          <b>{label}</b>
          {percent !== null ? (
            <span className={styles.percent} data-kind={originalPercent !== null ? 'original' : 'current'}>
              {percentLabel} {formatPercent(percent)}
            </span>
          ) : null}
          {active > 0 ? <span>{plural(active, 'in progress', 'in progress')}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
