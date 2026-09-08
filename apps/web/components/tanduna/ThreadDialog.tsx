'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import styles from './ThreadedConversation.module.css';

/** A real modal keeps the channel mounted and makes its controls inert until Back. */
export function ThreadDialog({ children, threadId }: { children: ReactNode; threadId: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.querySelector<HTMLElement>(
      `[data-thread-link="${CSS.escape(threadId)}"]`,
    );
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      // Route cleanup can run after the browser's native focus restoration.
      // Restore the retained initiator only if no replacement modal has opened.
      requestAnimationFrame(() => {
        if (opener?.isConnected && !document.querySelector('dialog[open]')) {
          opener.focus({ preventScroll: true });
        }
      });
    };
  }, [threadId]);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-label="Message thread"
      onCancel={(event) => {
        event.preventDefault();
        router.back();
      }}
    >
      <div className={styles.dialogBar}>
        <p>Thread</p>
        <button type="button" className="td-btn td-btn-sm" onClick={() => router.back()}>
          Back to conversation
        </button>
      </div>
      {children}
    </dialog>
  );
}
