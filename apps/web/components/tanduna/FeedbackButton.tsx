'use client';

import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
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
 * Quiet Feedback control, placed by UtilityRow. Owns the native <dialog> so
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

  /**
   * The single close path. It runs synchronously inside the event that closes
   * the dialog (Escape's `cancel`, or the Cancel/Close click), so `open`,
   * aria-expanded and focus never lag behind the DOM. The native `close` event
   * is queued and arrives a few milliseconds later; if React state only changed
   * there, an immediate Enter on the button would be swallowed (state already
   * true) and the late close would then discard the reopen. Safe when already closed.
   */
  const closeNow = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    setOpen(false);
    // Native return-focus can miss when the focused element was inside a lazily mounted subtree.
    triggerRef.current?.focus();
  }, []);

  // Escape. Close it ourselves now rather than after the browser's own queued close.
  const handleCancel = useCallback(
    (event: SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault();
      closeNow();
    },
    [closeNow],
  );

  // Any native close not started above. Because `close` is queued, it can fire for a
  // dialog that was already unmounted, or replaced by a fresh one, or reopened; only
  // the currently mounted and actually closed dialog may drive state.
  const handleClose = useCallback(
    (event: SyntheticEvent<HTMLDialogElement>) => {
      const dialog = event.currentTarget;
      if (dialog !== dialogRef.current || dialog.open) return;
      closeNow();
    },
    [closeNow],
  );

  const openNow = useCallback(() => {
    const dialog = dialogRef.current;
    // State and DOM should never disagree, but if they do, reopen the mounted element directly.
    if (open && dialog && !dialog.open) dialog.showModal();
    setOpen(true);
  }, [open]);

  // The surrounding utility row is owned by UtilityRow (server); this renders only the control and its dialog.
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="td-btn td-btn-ghost td-btn-sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openNow}
      >
        Feedback
      </button>
      {open ? (
        <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={TITLE_ID} onCancel={handleCancel} onClose={handleClose}>
          <Shell>
            <FormLoadBoundary key={attempt} onRetry={retryLoad} onClose={closeNow}>
              <Suspense
                fallback={
                  <>
                    <p className="td-hint" role="status">
                      Loading…
                    </p>
                    <div className={`td-form-actions ${styles.actions}`}>
                      <button type="button" className="td-btn td-btn-ghost" onClick={closeNow}>
                        Cancel
                      </button>
                    </div>
                  </>
                }
              >
                <FeedbackForm state={state} setState={setState} onRequestClose={closeNow} />
              </Suspense>
            </FormLoadBoundary>
          </Shell>
        </dialog>
      ) : null}
    </>
  );
}
