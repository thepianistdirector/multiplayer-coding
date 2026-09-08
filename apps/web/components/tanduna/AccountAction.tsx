'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clearConversationDrafts, conversationDraftGeneration } from '../../lib/conversation-draft';

const SIGNED_OUT_PATH = '/auth/sign-in?notice=signed-out';

/** A successful HTTP response alone is not confirmation that the session ended. */
export async function requestAccountSignOut(request: typeof fetch = fetch): Promise<void> {
  const draftGeneration = conversationDraftGeneration();
  const response = await request('/api/v1/auth/sign-out', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Sign-out was not confirmed');
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== 'object' ||
    !('status' in result) ||
    result.status !== 'signed_out' ||
    !('redirectTo' in result) ||
    result.redirectTo !== SIGNED_OUT_PATH
  ) {
    throw new Error('Sign-out was not confirmed');
  }
  clearConversationDrafts(draftGeneration);
}

/** Session handling belongs to the sign-out endpoint; navigation submits a native POST. */
export function AccountAction({ signedIn }: { signedIn: boolean }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!signedIn) clearConversationDrafts();
  }, [signedIn]);
  useEffect(() => {
    if (failed) errorRef.current?.focus();
  }, [failed]);
  const signOut = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    try {
      await requestAccountSignOut();
      window.location.assign(SIGNED_OUT_PATH);
    } catch {
      setFailed(true);
      setPending(false);
      inFlight.current = false;
    }
  };
  if (!signedIn) {
    return (
      <Link href="/auth/sign-in" className="td-btn td-btn-sm shrink-0">
        Sign in
      </Link>
    );
  }
  return (
    <>
      <form
        action="/api/v1/auth/sign-out"
        method="post"
        className="shrink-0"
        onSubmit={(event) => {
          event.preventDefault();
          void signOut();
        }}
      >
        <button ref={buttonRef} type="submit" className="td-btn td-btn-sm" disabled={pending}>
          {pending ? 'Signing out…' : 'Sign out'}
        </button>
      </form>
      {failed
        ? createPortal(
            <div
              ref={errorRef}
              tabIndex={-1}
              role="alert"
              className="td-notice fixed left-4 right-4 top-16 z-50 mx-auto max-w-sm outline-none"
              data-tone="danger"
            >
              <p>Sign-out was not confirmed. Your current page is still here.</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className="td-btn td-btn-sm"
                  onClick={() => {
                    void signOut();
                  }}
                >
                  Try again
                </button>
                <button
                  type="button"
                  className="td-btn td-btn-ghost td-btn-sm"
                  onClick={() => {
                    setFailed(false);
                    requestAnimationFrame(() => buttonRef.current?.focus());
                  }}
                >
                  Dismiss
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
