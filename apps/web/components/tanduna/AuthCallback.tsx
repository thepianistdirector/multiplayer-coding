'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  AUTH_ENDPOINTS,
  isUncertainOutcome,
  postAuth,
  readCallbackParams,
  type AuthOutcome,
  type CallbackParams,
} from './AuthContract';
import { AuthNotice, OutcomePanel, PanelActions, useFocusWhen } from './AuthFields';
import { AuthNewPasswordForm } from './AuthNewPasswordForm';
import { authReturnEntry } from '../../lib/auth-return';
import styles from './AuthForms.module.css';

type Phase =
  | { kind: 'reading' }
  | { kind: 'working' }
  | { kind: 'confirm'; accessToken: string; email: string; recovery: boolean }
  /** A recovery link: the token waits in memory until the person sets a new password. */
  | { kind: 'recovery'; accessToken: string }
  | { kind: 'failed'; outcome: Extract<AuthOutcome, { kind: 'error' }> }
  | { kind: 'link-failed'; expired: boolean; description: string | null }
  | { kind: 'code-unsupported' }
  | { kind: 'empty' };

/**
 * Completes a sign-in that started elsewhere: the GitHub provider, an email
 * confirmation link, or a recovery link. The browser arrives with an access
 * token in the URL fragment; it is read once and removed from the address bar.
 *
 * Every link first previews its verified account without creating a session.
 * An explicit confirmation then signs in, or opens the password form for a
 * recovery link. The URL's type controls presentation only, never identity.
 * No success is shown until the server has answered.
 */
export function AuthCallback({ nextPath = null }: { nextPath?: string | null }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'reading' });
  const started = useRef(false);
  const noticeRef = useRef<HTMLDivElement | null>(null);
  useFocusWhen(
    noticeRef,
    phase.kind !== 'reading' && phase.kind !== 'working' && phase.kind !== 'recovery' ? phase.kind : null,
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params: CallbackParams = readCallbackParams(window.location.search, window.location.hash);
    // Tokens and codes do not belong in the address bar or in history once read.
    if (params.kind !== 'empty') {
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (params.kind === 'failed') {
      setPhase({ kind: 'link-failed', expired: params.expired, description: params.description });
      return;
    }
    if (params.kind === 'code') {
      setPhase({ kind: 'code-unsupported' });
      return;
    }
    if (params.kind === 'empty') {
      setPhase({ kind: 'empty' });
      return;
    }
    setPhase({ kind: 'working' });
    void postAuth('callback', AUTH_ENDPOINTS.callback, { accessToken: params.accessToken }).then((outcome) => {
      if (outcome.kind === 'account_confirmation_required') {
        setPhase({ kind: 'confirm', accessToken: params.accessToken, email: outcome.email, recovery: params.type === 'recovery' });
        return;
      }
      if (outcome.kind === 'error') {
        setPhase({ kind: 'failed', outcome });
        return;
      }
      setPhase({ kind: 'empty' });
    });
  }, []);

  if (phase.kind === 'confirm') {
    const pending = phase;
    return (
      <OutcomePanel title="Confirm your account" focusRef={noticeRef}>
        <p>This link is for <strong>{pending.email}</strong>.</p>
        <p>Continue only if this is the account you intend to use.</p>
        <PanelActions>
          <button type="button" className="td-btn td-btn-hero" onClick={() => {
            if (pending.recovery) {
              setPhase({ kind: 'recovery', accessToken: pending.accessToken });
              return;
            }
            setPhase({ kind: 'working' });
            void postAuth('callback', AUTH_ENDPOINTS.callback, { accessToken: pending.accessToken, confirmAccount: 'true' }).then((outcome) => {
              if (outcome.kind === 'error') setPhase({ kind: 'failed', outcome });
              else if (outcome.kind === 'navigate') window.location.assign(outcome.to);
              else setPhase({ kind: 'empty' });
            });
          }}>Continue as {pending.email}</button>
          <Link href={authReturnEntry('/auth/sign-in', nextPath)} className="td-btn">Use another account</Link>
        </PanelActions>
      </OutcomePanel>
    );
  }

  if (phase.kind === 'reading' || phase.kind === 'working') {
    return (
      <div className={styles.working} role="status" aria-live="polite">
        <span className={styles.workingDot} aria-hidden="true" />
        <span>{phase.kind === 'reading' ? 'Reading the sign-in link…' : 'Completing sign-in…'}</span>
      </div>
    );
  }

  if (phase.kind === 'recovery') {
    return <AuthNewPasswordForm accessToken={phase.accessToken} />;
  }

  if (phase.kind === 'link-failed') {
    return (
      <>
        <OutcomePanel
          title={phase.expired ? 'This link has expired or was already used' : 'The sign-in did not complete'}
          focusRef={noticeRef}
        >
          <p>
            {phase.expired
              ? 'Email links work once and for a limited time. Request a new one and open the newest email.'
              : phase.description
                ? `The provider reported: ${phase.description}`
                : 'The provider did not return a usable sign-in. Nothing was changed on your account.'}
          </p>
          <PanelActions>
            <Link href={authReturnEntry('/auth/sign-in', nextPath)} className="td-btn td-btn-hero">
              Sign in
            </Link>
            <Link href="/auth/recover" className="td-btn">
              New recovery link
            </Link>
            <Link href={authReturnEntry('/auth/sign-up', nextPath)} className="td-btn">
              Create account again
            </Link>
          </PanelActions>
        </OutcomePanel>
        <p className={styles.fine}>
          Creating the account again with the same email sends a fresh confirmation link if the first was never
          opened.
        </p>
      </>
    );
  }

  if (phase.kind === 'code-unsupported') {
    return (
      <OutcomePanel title="This link cannot be completed here yet" focusRef={noticeRef}>
        <p>
          The link carried an exchange code instead of a session. This server’s sign-in uses tokens in the link
          itself, so a code exchange is not supported and nothing was signed in.
        </p>
        <PanelActions>
          <a href={authReturnEntry('/api/v1/auth/github', nextPath)} className="td-btn td-btn-hero">
            Try GitHub again
          </a>
          <Link href={authReturnEntry('/auth/sign-in', nextPath)} className="td-btn">
            Sign in with email
          </Link>
        </PanelActions>
      </OutcomePanel>
    );
  }

  if (phase.kind === 'empty') {
    return (
      <OutcomePanel title="Nothing to complete" focusRef={noticeRef}>
        <p>This page finishes a sign-in that starts from the sign-in screen or from an email link.</p>
        <PanelActions>
          <Link href={authReturnEntry('/auth/sign-in', nextPath)} className="td-btn td-btn-hero">
            Go to sign in
          </Link>
          <Link href="/explore" className="td-btn">
            Explore projects
          </Link>
        </PanelActions>
      </OutcomePanel>
    );
  }

  // A failed automatic submission. A rejected link is definite; a lost or internal
  // failure is not, because the server may have signed the person in before the
  // answer was lost, so the first offer is to look at the home.
  const { outcome } = phase;
  const uncertain = isUncertainOutcome(outcome.code);
  const heading =
    outcome.code === 'invalid_link'
      ? 'This sign-in link is no longer valid.'
      : uncertain
        ? 'The sign-in did not finish.'
        : outcome.code === 'rate_limited'
          ? 'Too many attempts.'
          : 'The sign-in did not complete.';
  return (
    <>
      <AuthNotice tone="danger" role="alert" focusRef={noticeRef}>
        <p>
          <b>{heading}</b>
        </p>
        <p>{outcome.message}</p>
        <p>
          {uncertain
            ? 'The link’s token was used once and is not kept by this page; it will not be sent again.'
            : 'The link’s token was not kept. Start again from one of the options below.'}
        </p>
      </AuthNotice>
      <PanelActions>
        {uncertain ? (
          <Link href="/app" className="td-btn td-btn-hero">
            Open your home
          </Link>
        ) : (
          <a href={authReturnEntry('/api/v1/auth/github', nextPath)} className="td-btn td-btn-hero">
            Try GitHub again
          </a>
        )}
        <Link href={authReturnEntry('/auth/sign-in', nextPath)} className="td-btn">
          Sign in with email
        </Link>
        {uncertain ? (
          <a href={authReturnEntry('/api/v1/auth/github', nextPath)} className="td-btn">
            Try GitHub again
          </a>
        ) : (
          <Link href={authReturnEntry('/auth/sign-up', nextPath)} className="td-btn">
            Create account again
          </Link>
        )}
      </PanelActions>
      {outcome.code === 'invalid_link' ? (
        <p className={styles.fine}>
          A confirmation email is issued again when you create the account with the same address; a GitHub sign-in
          simply starts over.
        </p>
      ) : null}
    </>
  );
}
