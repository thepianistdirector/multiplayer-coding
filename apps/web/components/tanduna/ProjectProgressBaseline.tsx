'use client';

/*
 * The original plan reference on the roadmap page.
 *
 * The original plan is the immutable task count the authorized project admin
 * explicitly confirmed; it is never assumed from a first publication. Once set,
 * every viewer can read it and this UI never overwrites it. Setting it is one
 * deliberate form submission through the bound server action root supplies:
 * the server counts ALL current published tasks at the moment it confirms, and
 * later added or cancelled scope does not change the saved record.
 *
 * Nothing here decides who may confirm, stores anything locally, polls, or shows
 * success before the server answers. A response is applied only when it names
 * this project. Dates print in UTC so server and client render the same text.
 */
import { useActionState, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ProgressBaselineAction, ProgressBaselineDisplay, ProgressBaselineState } from '../../lib/project-progress-baseline';
import { plural } from './labels';
import styles from './ProjectProgressBaseline.module.css';

const IDLE: ProgressBaselineState = { status: 'idle' };

/*
 * After a server action resolves, React resets the form natively, which returns the
 * acknowledgement checkbox DOM to defaultChecked=false while the controlled state and
 * React's own props still hold true. Root verified in the production build that a
 * React synthetic onReset handler does not stop that reset, and that a native
 * "reset" listener calling preventDefault does. This form has no reset operation of
 * its own: success replaces it with the saved reference, and a new project/viewer
 * remounts fresh through root's key. Cancelling the native reset keeps DOM and state
 * aligned on an error; it asserts nothing about confirmation.
 */
function preventNativeReset(event: Event): void {
  event.preventDefault();
}

/** Stable UTC calendar date, YYYY-MM-DD, from a millisecond timestamp. */
export function baselineDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function BaselineFacts({ baseline }: { baseline: ProgressBaselineDisplay }) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>Quests</dt>
        <dd>{baseline.taskCount}</dd>
      </div>
      <div>
        <dt>Waves</dt>
        <dd>{baseline.waveCount}</dd>
      </div>
      <div>
        <dt>Confirmed</dt>
        <dd>
          <time dateTime={baselineDate(baseline.confirmedAt)}>{baselineDate(baseline.confirmedAt)}</time> UTC
        </dd>
      </div>
    </dl>
  );
}

export function ProjectProgressBaseline({
  projectSlug,
  taskCount,
  waveCount,
  baseline,
  canConfirm,
  action,
}: {
  projectSlug: string;
  /** Current published task count, shown as a preview only; the server counts at confirmation. */
  taskCount: number;
  waveCount: number;
  /** The saved reference, or null when none has been set. */
  baseline: ProgressBaselineDisplay | null;
  /** Whether this viewer may set the reference; decided by the route, not here. */
  canConfirm: boolean;
  action: ProgressBaselineAction;
}) {
  const id = useId();
  const [state, formAction, pending] = useActionState(action, IDLE);
  // The acknowledgement is controlled local state: React resets an uncontrolled form
  // after a resolved server action, which would silently discard the admin's intent
  // when the action returns an error. Root keys this component to project + viewer,
  // so a different project or viewer starts fresh and unchecked.
  const [acknowledged, setAcknowledged] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  // Stable callback ref: installs the native reset listener when the form mounts and
  // removes it from the previous element when the form unmounts or is replaced.
  const guardedForm = useRef<HTMLFormElement | null>(null);
  const resetGuard = useCallback((form: HTMLFormElement | null) => {
    guardedForm.current?.removeEventListener('reset', preventNativeReset);
    guardedForm.current = form;
    form?.addEventListener('reset', preventNativeReset);
  }, []);
  // Only a response about this project counts; a stale or foreign one is ignored.
  const response = state.status !== 'idle' && state.projectSlug === projectSlug ? state : null;
  // The saved record read by the page is authoritative and never replaced; a response
  // only fills in when the page had none.
  const shown: ProgressBaselineDisplay | null =
    baseline ?? (response && (response.status === 'saved' || response.status === 'existing') ? response.baseline : null);
  const error = response?.status === 'error' ? response.message : null;

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error, state]);

  if (shown) {
    return (
      <details className={styles.reference}>
        <summary className={styles.summary}>
          Original plan reference
          <span className={styles.summaryNote}>{plural(shown.taskCount, 'quest')} · {plural(shown.waveCount, 'wave')}</span>
        </summary>
        <div className={styles.body}>
          {response?.status === 'saved' ? (
            <p className={styles.notice} role="status">
              Original plan set.
            </p>
          ) : response?.status === 'existing' ? (
            <p className={styles.notice} role="status">
              Original plan was already set.
            </p>
          ) : null}
          <BaselineFacts baseline={shown} />
          <p className={styles.note}>
            Fixed reference for original-plan progress. It recorded the current published scope at confirmation; scope added or
            cancelled since does not change it.
          </p>
        </div>
      </details>
    );
  }

  if (!canConfirm) {
    return <p className={styles.absent}>No original plan reference has been set for this project.</p>;
  }

  const empty = taskCount === 0;
  return (
    <details className={styles.reference}>
      <summary className={styles.summary}>Set original plan</summary>
      <div className={styles.body}>
        <p className={styles.note}>
          The original plan is a fixed reference for progress. Confirming it records the count of all current published quests and
          waves at the moment the server confirms. Scope added or cancelled later does not change it, and it cannot be set again.
        </p>
        <dl className={styles.facts} aria-label="Current published scope, preview">
          <div>
            <dt>Quests now</dt>
            <dd>{taskCount}</dd>
          </div>
          <div>
            <dt>Waves now</dt>
            <dd>{waveCount}</dd>
          </div>
        </dl>
        <p className={styles.note}>These counts are a preview of the current scope, not a saved selection.</p>
        {empty ? (
          <p className={styles.note} id={`${id}-empty`}>
            A published quest is needed before the original plan can be set.
          </p>
        ) : null}
        <form
          ref={resetGuard}
          action={formAction}
          className={styles.form}
          aria-busy={pending}
          aria-describedby={empty ? `${id}-empty` : undefined}
        >
          <label className={styles.check}>
            <input
              type="checkbox"
              name="confirmBaseline"
              value="yes"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              disabled={empty || pending}
            />
            <span>Use the current published scope as the fixed original plan.</span>
          </label>
          <button type="submit" className="td-btn td-btn-primary td-btn-sm" disabled={empty || pending} aria-disabled={empty || pending}>
            {pending ? 'Confirming…' : 'Confirm original plan'}
          </button>
        </form>
        {error ? (
          <p ref={errorRef} tabIndex={-1} className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </details>
  );
}
