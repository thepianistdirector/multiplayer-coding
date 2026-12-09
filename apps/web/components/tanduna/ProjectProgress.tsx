import Link from 'next/link';
import { useId } from 'react';
import { plural } from './labels';
import styles from './ProjectProgress.module.css';
import { waveNameIsNumbered } from '../../lib/wave-label';

/*
 * Project progress in the unit Tanduna has: published tasks.
 *
 * Two distinct figures, never merged:
 *   original-plan achievement = done / originalTaskCount, unbounded (scope can grow past 100%);
 *   current-scope completion  = done / total, bounded 0..100 and never rounded up to 100 while
 *                               work remains.
 * Cancelled or replaced (superseded) tasks leave the current scope and are counted as
 * cancelled: one count per excluded canonical task, not per historical snapshot. The
 * original baseline is the
 * immutable task count the authorized project admin explicitly confirmed; it is not the
 * first publication, and later added or cancelled scope never changes it. Null means no
 * baseline has been set. All counts arrive validated from the backend; nothing here reads
 * tasks, infers time or effort, or invents a wave order.
 */

export interface ProgressCounts {
  /** Current published scope, cancelled tasks excluded. */
  total: number;
  done: number;
  /** CLAIMED, IN_PROGRESS or IN_REVIEW. */
  active: number;
  /** BLOCKED. */
  blocked: number;
  /**
   * Current canonical tasks that are CANCELLED or superseded (replaced), as the backend
   * counts them: shown as excluded, never counted in total. Native supersession sets
   * CANCELLED; older malformed rows may carry another status with supersession and are
   * counted here too. One count per excluded canonical task, not per snapshot.
   */
  cancelled: number;
}

export interface ProgressSummary {
  progress: ProgressCounts;
  /** Named waves with positive current scope; done means every task of the wave is DONE. */
  waves: { total: number; done: number };
  /** Immutable task count confirmed by the project admin as the original plan; null when not set. */
  originalTaskCount: number | null;
}

/** Tasks neither done, active nor blocked: planned and not started. Never negative. */
export function remainingCount(counts: ProgressCounts): number {
  return Math.max(0, counts.total - counts.done - counts.active - counts.blocked);
}

/**
 * Percentage with at most one decimal, or null without a denominator. Work that is
 * not finished never rounds up to 100: 999 of 1000 reads 99.9, not 100. Values above
 * 100 are returned as they are; the caller decides how to present the overrun.
 */
export function progressPercent(done: number, denominator: number): number | null {
  if (!(denominator > 0)) return null;
  const rounded = Math.round((done / denominator) * 1000) / 10;
  if (done < denominator && rounded >= 100) return 99.9;
  return rounded;
}

/** "66.7%", "100%", "120%". */
export function formatPercent(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

/** Legend and valuetext for one scope: the same words in the same order everywhere. */
function breakdown(counts: ProgressCounts): { key: 'done' | 'active' | 'blocked' | 'remaining'; count: number; label: string }[] {
  return [
    { key: 'done', count: counts.done, label: 'completed' },
    { key: 'active', count: counts.active, label: 'in progress' },
    { key: 'blocked', count: counts.blocked, label: 'blocked' },
    { key: 'remaining', count: remainingCount(counts), label: 'not started' },
  ];
}

function scopeValueText(counts: ProgressCounts): string {
  const parts = breakdown(counts)
    .filter((part) => part.count > 0)
    .map((part) => `${part.count} ${part.label}`);
  return `${counts.done} of ${plural(counts.total, 'quest')} completed${parts.length > 1 ? `: ${parts.join(', ')}` : ''}`;
}

/**
 * The current-scope track: completed, in progress and blocked as distinct segments of
 * one bounded bar, the rest as plain track. The text beside it carries the same facts.
 */
function ScopeTrack({ counts, label }: { counts: ProgressCounts; label: string }) {
  const width = (count: number) => (counts.total > 0 ? `${(count / counts.total) * 100}%` : '0%');
  return (
    <div
      className={styles.track}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(counts.total, 1)}
      aria-valuenow={Math.min(counts.done, Math.max(counts.total, 1))}
      aria-valuetext={counts.total > 0 ? scopeValueText(counts) : 'No current quests'}
    >
      {counts.done > 0 ? <span className={styles.segDone} style={{ width: width(counts.done) }} /> : null}
      {counts.active > 0 ? <span className={styles.segActive} style={{ width: width(counts.active) }} /> : null}
      {counts.blocked > 0 ? <span className={styles.segBlocked} style={{ width: width(counts.blocked) }} /> : null}
    </div>
  );
}

/** Colour swatches with the counts spelled out, so the breakdown reads without colour. */
function ScopeLegend({ counts }: { counts: ProgressCounts }) {
  const parts = breakdown(counts).filter((part) => part.count > 0 || part.key === 'done');
  return (
    <ul className={styles.legend}>
      {parts.map((part) => (
        <li key={part.key}>
          <span className={styles.swatch} data-part={part.key} aria-hidden="true" />
          {part.count} {part.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Original-plan track: completed work only, measured against the confirmed count. When
 * completed tasks outnumber the original count the track scales to the completed count
 * and a marked line shows where the original plan ended, so nothing is clipped. Geometry
 * and overrun come from the exact counts, not the rounded percentage. The accessible
 * range grows with the count too: value never exceeds max.
 */
function OriginalTrack({ done, original, percent }: { done: number; original: number; percent: number }) {
  const over = done > original;
  const scale = Math.max(done, original);
  const fill = (done / scale) * 100;
  const threshold = (original / scale) * 100;
  return (
    <div
      className={styles.track}
      data-over={over ? 'true' : 'false'}
      role="meter"
      aria-label="Original plan achievement"
      aria-valuemin={0}
      aria-valuemax={Math.max(original, done)}
      aria-valuenow={done}
      aria-valuetext={`${plural(done, 'completed quest')} against an original reference of ${plural(original, 'quest')}, ${formatPercent(percent)}${over ? ', beyond the original reference' : ''}`}
    >
      {done > 0 ? <span className={styles.segDone} style={{ width: `${fill}%` }} /> : null}
      {over ? <span className={styles.marker} style={{ left: `${threshold}%` }} aria-hidden="true" /> : null}
    </div>
  );
}

/**
 * Compact progress summary: heading, the two labelled percentages, task and wave counts,
 * the breakdown track and a one-line caption. `href` links to the full roadmap. `compact`
 * tightens it for a page title row. `heading` names the scope ("Project progress" for
 * the whole project, "Plan progress" for one publication); default "Progress".
 */
export function ProjectProgress({
  summary,
  href,
  compact = false,
  heading = 'Progress',
}: {
  summary: ProgressSummary;
  href?: string;
  compact?: boolean;
  heading?: string;
}) {
  const id = useId();
  const { progress, waves, originalTaskCount } = summary;
  const original = originalTaskCount !== null && originalTaskCount > 0 ? originalTaskCount : null;
  const originalPercent = original === null ? null : progressPercent(progress.done, original);
  const currentPercent = progressPercent(progress.done, progress.total);
  const hasScope = originalPercent !== null || currentPercent !== null;
  const scopeChanged = original !== null && original !== progress.total;

  return (
    <section className={styles.progress} data-compact={compact ? 'true' : 'false'} aria-labelledby={`${id}-title`}>
      <div className={styles.head}>
        <h2 id={`${id}-title`} className={styles.title}>{heading}</h2>
        {href ? (
          <Link href={href} className={styles.link} prefetch={false}>
            Roadmap
          </Link>
        ) : null}
      </div>

      {!hasScope ? (
        <p className={styles.empty}>
          {progress.cancelled > 0
            ? `No quests in the current published scope. Excluded: ${plural(progress.cancelled, 'cancelled or replaced quest')}.`
            : 'No published scope yet. Progress appears once a quest plan is published.'}
        </p>
      ) : (
        <>
          <dl className={styles.figures}>
            {original !== null && originalPercent !== null ? (
              <div className={styles.figure} data-kind="original">
                <dt>Original plan</dt>
                <dd>
                  <b>{formatPercent(originalPercent)}</b>
                  <span>
                    {progress.done} of {original} planned
                  </span>
                </dd>
              </div>
            ) : null}
            <div className={styles.figure} data-kind="current">
              <dt>Current scope</dt>
              <dd>
                {currentPercent !== null ? <b>{formatPercent(currentPercent)}</b> : <b className={styles.none}>—</b>}
                <span>{progress.total > 0 ? `${progress.done} of ${progress.total} quests` : 'no quests in current scope'}</span>
              </dd>
            </div>
            <div className={styles.figure} data-kind="waves">
              <dt>Waves</dt>
              <dd>
                <b>{waves.total > 0 ? `${waves.done}/${waves.total}` : '—'}</b>
                <span>{waves.total > 0 ? 'complete' : 'no waves'}</span>
              </dd>
            </div>
          </dl>

          <div className={styles.bars}>
            {original !== null && originalPercent !== null ? (
              <div className={styles.bar}>
                <p className={styles.barLabel}>
                  <span>Original plan</span>
                  {progress.done > original ? <span className={styles.barNote}>line marks 100% of the original plan</span> : null}
                </p>
                <OriginalTrack done={progress.done} original={original} percent={originalPercent} />
              </div>
            ) : null}
            <div className={styles.bar}>
              {/* With one bar its figure above already names it; the label only tells two bars apart. */}
              {original !== null && originalPercent !== null ? (
                <p className={styles.barLabel}>
                  <span>Current scope</span>
                </p>
              ) : null}
              <ScopeTrack counts={progress} label="Current scope completion" />
              <ScopeLegend counts={progress} />
            </div>
          </div>

          <p className={styles.caption}>
            {scopeChanged && original !== null
              ? `Counted from completed quests. The confirmed original plan listed ${original}; the current published scope holds ${progress.total}.`
              : 'Counted from completed quests in the published plan.'}
            {progress.cancelled > 0
              ? ` Excluded: ${plural(progress.cancelled, 'cancelled or replaced quest')}.`
              : ' Cancelled or replaced quests are excluded.'}
          </p>
        </>
      )}
    </section>
  );
}

/** A wave's state from its counts only. A wave whose tasks are all cancelled or replaced is removed scope, never complete. */
export function waveState(counts: ProgressCounts): { label: string; tone: 'success' | 'accent' | 'warning' | 'neutral' | 'muted' } {
  if (counts.total === 0) return counts.cancelled > 0 ? { label: 'Cancelled or replaced', tone: 'muted' } : { label: 'No current quests', tone: 'muted' };
  if (counts.done === counts.total) return { label: 'Complete', tone: 'success' };
  if (counts.active > 0) return { label: 'In progress', tone: 'accent' };
  if (counts.blocked > 0) return { label: 'Blocked', tone: 'warning' };
  if (counts.done > 0) return { label: 'Partly complete', tone: 'neutral' };
  return { label: 'Not started', tone: 'muted' };
}

/**
 * One wave as a noninteractive summary card. The saved name is printed verbatim; the
 * ordinal is the wave's position inside its own plan and is only passed by a caller
 * that has that plan's full wave list.
 */
export function WaveProgress({ name, counts, ordinal, note, dates }: { name: string; counts: ProgressCounts; ordinal?: number; note?: string; dates?: string | null }) {
  const state = waveState(counts);
  const percent = progressPercent(counts.done, counts.total);
  return (
    <article className={styles.wave} data-state={state.tone}>
      <header className={styles.waveHead}>
        <h3 className={styles.waveName}>
          {ordinal !== undefined && !waveNameIsNumbered(name) ? <span className={styles.waveOrdinal}>Wave {ordinal}</span> : null}
          <span>{name}</span>
          {dates ? <span className={styles.waveDates}>{dates}</span> : null}
        </h3>
        <span className={styles.waveState} data-tone={state.tone}>
          {state.label}
        </span>
      </header>
      <p className={styles.waveFigure}>
        <b>{percent !== null ? formatPercent(percent) : '—'}</b>
        <span>
          {counts.total > 0
            ? `${counts.done} of ${plural(counts.total, 'quest')} completed`
            : counts.cancelled > 0
              ? `${plural(counts.cancelled, 'quest')} cancelled or replaced`
              : 'No quests in the current scope'}
        </span>
      </p>
      {counts.total > 0 ? (
        <>
          <ScopeTrack counts={counts} label={`${name} completion`} />
          <ScopeLegend counts={counts} />
        </>
      ) : null}
      {counts.total > 0 && counts.cancelled > 0 ? <p className={styles.waveNote}>Excluded: {plural(counts.cancelled, 'cancelled or replaced quest')}.</p> : null}
      {note ? <p className={styles.waveNote}>{note}</p> : null}
    </article>
  );
}
