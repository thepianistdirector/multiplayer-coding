'use client';

import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from '@clerk/react';
import { useEffect, useRef, useState } from 'react';
import { authReturnEntry } from '../../lib/auth-return';

/** The widget uses the page's own colours, so it follows the day and night theme with it. */
const APPEARANCE = {
  variables: {
    colorPrimary: 'var(--accent-primary)',
    colorPrimaryForeground: 'var(--accent-ink)',
    colorBackground: 'var(--bg-surface)',
    colorForeground: 'var(--text-primary)',
    colorMuted: 'var(--bg-elevated)',
    colorMutedForeground: 'var(--text-muted)',
    colorNeutral: 'var(--text-primary)',
    colorInput: 'var(--bg-surface)',
    colorInputForeground: 'var(--text-primary)',
    colorDanger: 'var(--danger)',
    colorSuccess: 'var(--success)',
    colorWarning: 'var(--warning)',
    colorRing: 'var(--focus-ring)',
    fontFamily: 'var(--font-sans)',
    fontSize: '15px',
    borderRadius: '10px',
  },
  elements: {
    rootBox: { width: '100%' },
    cardBox: { maxWidth: '100%', width: '100%', boxShadow: 'var(--ticket-shadow)', border: '1px solid var(--border-subtle)' },
    formFieldInput: { minHeight: '44px', fontSize: '16px' },
    formButtonPrimary: { minHeight: '44px' },
    socialButtonsBlockButton: { minHeight: '44px' },
  },
};

/**
 * Clerk's own sign-in and sign-up, then one same-origin exchange of the Clerk session token for the
 * app session cookie that every page and permission reads.
 */
export function ClerkAuthPanel({
  publishableKey,
  mode,
  next,
  signedOut,
}: {
  publishableKey: string;
  mode: 'sign-in' | 'sign-up';
  next: string | null;
  signedOut: boolean;
}) {
  return (
    <ClerkProvider publishableKey={publishableKey} appearance={APPEARANCE} afterSignOutUrl="/auth/sign-in?notice=signed-out">
      <ClerkExchange mode={mode} next={next} signedOut={signedOut} />
    </ClerkProvider>
  );
}

function ClerkExchange({ mode, next, signedOut }: { mode: 'sign-in' | 'sign-up'; next: string | null; signedOut: boolean }) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const clerk = useClerk();
  const [failure, setFailure] = useState<string | null>(null);
  const [exchanging, setExchanging] = useState(false);
  const started = useRef(false);
  // After an app sign-out, the Clerk session ends too, once, before anyone signs in again.
  const endClerkSession = useRef(signedOut);

  useEffect(() => {
    if (!isLoaded) return;
    if (endClerkSession.current) {
      endClerkSession.current = false;
      if (isSignedIn) {
        started.current = true; // no exchange while the Clerk sign-out is in flight
        void clerk.signOut({ redirectUrl: '/auth/sign-in?notice=signed-out' });
        return;
      }
    }
    if (!isSignedIn || started.current) return;
    started.current = true;
    setExchanging(true);
    void (async () => {
      try {
        const token = await getToken();
        const response = await fetch('/api/v1/auth/clerk/exchange', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token, next }),
        });
        const body = (await response.json().catch(() => null)) as
          | { redirectTo?: string; error?: { message?: string } }
          | null;
        if (response.ok && typeof body?.redirectTo === 'string') {
          window.location.assign(body.redirectTo);
          return;
        }
        setFailure(body?.error?.message ?? 'Sign-in could not be completed.');
      } catch {
        setFailure('Sign-in could not be completed.');
      }
      setExchanging(false);
    })();
  }, [isLoaded, isSignedIn, getToken, clerk, next]);

  if (failure) {
    return (
      <div className="td-notice" role="alert">
        <p>{failure}</p>
        <button
          type="button"
          className="td-link"
          onClick={() => {
            setFailure(null);
            started.current = false;
            void clerk.signOut({ redirectUrl: authReturnEntry('/auth/sign-in', next) });
          }}
        >
          Use another account
        </button>
      </div>
    );
  }
  if (exchanging || (isLoaded && isSignedIn)) {
    return <p role="status" className="td-notice">Signing you in…</p>;
  }
  const here = authReturnEntry(mode === 'sign-in' ? '/auth/sign-in' : '/auth/sign-up', next);
  return mode === 'sign-in' ? (
    <SignIn routing="hash" forceRedirectUrl={here} signUpUrl={authReturnEntry('/auth/sign-up', next)} />
  ) : (
    <SignUp routing="hash" forceRedirectUrl={here} signInUrl={authReturnEntry('/auth/sign-in', next)} />
  );
}
