'use client';

import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createFeedbackState, type FeedbackState } from './feedbackState';
import styles from './FeedbackForm.module.css';

const TITLE_ID = 'feedback-dialog-title';

/** The form chunk is requested only when the returned component first renders, inside an open dialog. */
function lazyForm() {
  return lazy(() => import('./FeedbackForm').then((m) => ({ default: m.FeedbackForm })));
}

/** Only the heading, the body and a Close/Cancel control; the form itself is a separate lazy chunk. */
function Shell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.body}>
      <h2 id={TITLE_ID} className={styles.title}>
        Feedback
      </h2>
      {children}
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
  onRetry: () => void;
  onClose: () => void;
}

/** Catches a stalled-then-failed or aborted form chunk; retry is explicit, never automatic. */
class FormLoadBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <div className="td-notice" data-tone="danger" role="alert">
          <p>The form could not load.</p>
        </div>
        <div className={`td-form-actions ${styles.actions}`}>
          <button type="button" className="td-btn td-btn-ghost" onClick={this.props.onClose}>
            Close
          </button>
          <button type="button" className="td-btn" onClick={this.props.onRetry} autoFocus>
            Retry
          </button>
        </div>
      </>
    );
  }
}

/**
 * Quiet Feedback control in the page's utility row. Owns the native <dialog> so
 * Escape, the dialog's own close and Cancel all end in the same place and return
 * focus to the button. Form state lives here, in memory only, so closing and
 * reopening keeps the draft or the unconfirmed submission; nothing is written to
 * storage. The form chunk is requested only on first open.
 */
export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FeedbackState>(createFeedbackState);
  const [attempt, setAttempt] = useState(0);
  // A fresh lazy instance per attempt: React.lazy caches a rejected import, so Retry needs a new one.
  const [FeedbackForm, setFeedbackForm] = useState(lazyForm);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const retryLoad = useCallback(() => {
    setFeedbackForm(() => lazyForm());
    setAttempt((n) => n + 1); // remounts the boundary so it leaves its failed state
  }, []);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [open]);

  // Fires for Escape, dialog.close() and any other native close path.
  const handleClosed = useCallback(() => {
    setOpen(false);
    // Native return-focus can miss when the focused element was inside a lazily mounted subtree.
    triggerRef.current?.focus();
  }, []);

  const requestClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    else handleClosed();
  }, [handleClosed]);

  return (
    <div className={styles.row}>
      <button
        ref={triggerRef}
        type="button"
        className="td-btn td-btn-ghost td-btn-sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        Feedback
      </button>
      {open ? (
        <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={TITLE_ID} onClose={handleClosed}>
          <Shell>
            <FormLoadBoundary key={attempt} onRetry={retryLoad} onClose={requestClose}>
              <Suspense
                fallback={
                  <>
                    <p className="td-hint" role="status">
                      Loading…
                    </p>
                    <div className={`td-form-actions ${styles.actions}`}>
                      <button type="button" className="td-btn td-btn-ghost" onClick={requestClose}>
                        Cancel
                      </button>
                    </div>
                  </>
                }
              >
                <FeedbackForm state={state} setState={setState} onRequestClose={requestClose} />
              </Suspense>
            </FormLoadBoundary>
          </Shell>
        </dialog>
      ) : null}
    </div>
  );
}
