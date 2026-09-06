import type { PlanProgress } from '../../lib/landing-campaigns';
import { plural } from './labels';
import styles from './PlanMeter.module.css';

/**
 * The plan meter: a campaign's progress in the unit Tanduna actually has, tasks.
 * Delivered work fills in mint, work in progress in a lighter tint, and the rest
 * of the plan stays as track. Where a funding site shows money raised against a
 * goal, this shows tasks delivered against the plan.
 */
export function PlanMeter({ plan, size = 'md', caption = true }: { plan: PlanProgress; size?: 'sm' | 'md' | 'lg'; caption?: boolean }) {
  const { done, active, total } = plan;
  const pct = (count: number) => (total === 0 ? 0 : Math.round((count / total) * 1000) / 10);
  const label = total === 0 ? 'No tasks yet' : `${done} of ${total} tasks delivered`;
  return (
    <div className={styles.meter} data-size={size}>
      <div
        className={styles.track}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={label}
        aria-label="Plan progress"
      >
        {done > 0 ? <span className={styles.done} style={{ width: `${pct(done)}%` }} /> : null}
        {active > 0 ? <span className={styles.active} style={{ width: `${pct(active)}%` }} /> : null}
      </div>
      {caption ? (
        <p className={styles.caption}>
          <b>{label}</b>
          {active > 0 ? <span>{plural(active, 'in progress', 'in progress')}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
