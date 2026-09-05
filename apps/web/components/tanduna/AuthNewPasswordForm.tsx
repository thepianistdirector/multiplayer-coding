'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import {
  AUTH_ENDPOINTS,
  errorWording,
  isUncertainOutcome,
  passwordConfirmProblem,
  passwordProblem,
  postAuth,
  type AuthOutcome,
} from './AuthContract';
import { AuthNotice, AuthSubmit, PanelActions, PasswordField, useFocusWhen, useRetryCountdown } from './AuthFields';
import styles from './AuthForms.module.css';

type Failure = Extract<AuthOutcome, { kind: 'error' }>;

/**
 * Shown when a recovery link arrives at the callback. The access token from the
 * link is held in memory only. Nothing is posted until the person has typed a
 * new password twice and pressed the button; then one request carries
 * {accessToken, newPassword} and a successful answer leaves the page through a
 * full navigation.
 *
 * The server saves the new password before it finishes the sign-in, so a lost
 * answer or an internal failure does not prove the password is unchanged. Those
 * outcomes are worded as unknown, the form is withdrawn so the password is never
 * re-sent by habit, and the next steps are: try signing in with the new
 * password, then request another link if that fails. A rejected link or a
 * rejected password is definite and says so.
 */
export function AuthNewPasswordForm({ accessToken }: { accessToken: string }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ password: string | null; confirmation: string | null }>({
    password: null,
    confirmation: null,
  });
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmationRef = useRef<HTMLInputElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);

  const waitSeconds = useRetryCountdown(failure?.retryAfterSec ?? null, attempt);
  useFocusWhen(alertRef, failure ? attempt : 0);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const problems = {
      password: passwordProblem(password, 'recovery'),
      confirmation: passwordConfirmProblem(password, confirmation),
    };
    setFieldErrors(problems);
    if (problems.password || problems.confirmation) {
      (problems.password ? passwordRef : confirmationRef).current?.focus();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFailure(null);
    const result = await postAuth('recovery', AUTH_ENDPOINTS.callback, { accessToken, newPassword: password });
    if (result.kind === 'navigate') {
      window.location.assign(result.to);
      return;
    }
    inFlight.current = false;
    setPending(false);
    setAttempt((current) => current + 1);
    setFailure(
      result.kind === 'error'
        ? result
        : { kind: 'error', code: 'unexpected', message: errorWording('recovery', 'unexpected', null), retryAfterSec: null },
    );
  }

  const uncertain = failure ? isUncertainOutcome(failure.code) : false;
  const linkRejected = failure?.code === 'invalid_link';
  // The form stays only for failures the person can correct by trying again here.
  const formWithdrawn = uncertain || linkRejected || failure?.code === 'unavailable';

  const heading = !failure
    ? null
    : uncertain
      ? 'The password change did not finish.'
      : linkRejected
        ? 'This recovery link is no longer valid.'
        : failure.code === 'invalid_input'
          ? 'That password was not accepted.'
          : failure.code === 'rate_limited'
            ? 'Too many attempts.'
            : failure.code === 'unavailable'
              ? 'Password recovery is not available here.'
              : 'The password was not changed.';

  const failureText =
    failure?.code === 'rate_limited' ? errorWording('recovery', 'rate_limited', waitSeconds) : failure?.message;

  if (failure && formWithdrawn) {
    return (
      <>
        <AuthNotice tone="danger" role="alert" focusRef={alertRef}>
          <p>
            <b>{heading}</b>
          </p>
          <p>{failureText}</p>
          {uncertain ? <p>The password you typed was not sent again, and this page will not resend it.</p> : null}
        </AuthNotice>
        <PanelActions>
          {uncertain ? (
            <Link href="/auth/sign-in" className="td-btn td-btn-hero">
              Sign in with the new password
            </Link>
          ) : null}
          <Link href="/auth/recover" className={uncertain ? 'td-btn' : 'td-btn td-btn-hero'}>
            Request another reset link
          </Link>
          {!uncertain ? (
            <Link href="/auth/sign-in" className="td-btn">
              Back to sign in
            </Link>
          ) : null}
        </PanelActions>
        <p className={styles.fine}>
          The link’s token was removed from the address bar and is not kept once you leave this page.
        </p>
      </>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-busy={pending || undefined} className={styles.form}>
      <div>
        <h2 className={styles.panelTitle}>Choose a new password</h2>
        <p className={styles.hint}>
          Your recovery link was read by this page. Nothing changes until you set the new password below and
          continue.
        </p>
      </div>

      {failure ? (
        <AuthNotice tone="danger" role="alert" focusRef={alertRef}>
          <p>
            <b>{heading}</b>
          </p>
          <p>{failureText}</p>
          <p>Your entries are kept below.</p>
        </AuthNotice>
      ) : null}

      <PasswordField
        id="recovery-password"
        name="newPassword"
        label="New password"
        autoComplete="new-password"
        hint="Use a password you do not use anywhere else."
        value={password}
        onChange={(value) => {
          setPassword(value);
          if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: null }));
        }}
        error={fieldErrors.password}
        inputRef={passwordRef}
      />
      <PasswordField
        id="recovery-password-confirm"
        name="newPasswordConfirmation"
        label="New password, again"
        autoComplete="new-password"
        value={confirmation}
        onChange={(value) => {
          setConfirmation(value);
          if (fieldErrors.confirmation) setFieldErrors((current) => ({ ...current, confirmation: null }));
        }}
        error={fieldErrors.confirmation}
        inputRef={confirmationRef}
      />

      <AuthSubmit pending={pending} pendingLabel="Saving password…" disabled={waitSeconds > 0}>
        {waitSeconds > 0 ? `Try again in ${waitSeconds}s` : 'Set password and sign in'}
      </AuthSubmit>

      <p className={styles.fine}>
        The link’s token stays in this page only and was removed from the address bar. Closing this page discards it;
        you can request another link from <Link href="/auth/recover">Reset your password</Link>.
      </p>
    </form>
  );
}
