'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import {
  AUTH_ENDPOINTS,
  USERNAME_EXAMPLE,
  USERNAME_MAX,
  USERNAME_PATTERN,
  errorWording,
  isUncertainOutcome,
  normalizeUsernameInput,
  postAuth,
  usernameProblem,
  type AuthOutcome,
} from './AuthContract';
import { AuthNotice, AuthSubmit, TextField, useFocusWhen, useRetryCountdown } from './AuthFields';
import { authReturnEntry, conversationReturnPath } from '../../lib/auth-return';
import styles from './AuthForms.module.css';

/** Where the orientation lives; reloaded after the server confirms the claim so it renders from saved data. */
const ORIENTATION_PATH = '/auth/onboarding';

/**
 * Username claim for a new account. The server assigns a provisional username at
 * sign-up; this form lets the person choose the one they will be known by. The
 * name is claimed only when the server answers ready; a conflict or a rule
 * failure keeps what was typed and explains what to change. On success the page
 * reloads so the first-steps orientation renders from the saved account.
 */
export function AuthUsernameForm({ initialUsername, email, nextPath = null }: { initialUsername: string; email: string; nextPath?: string | null }) {
  const destination = conversationReturnPath(nextPath);
  const orientationPath = authReturnEntry('/auth/onboarding', destination);
  const suggestion = USERNAME_PATTERN.test(initialUsername) ? initialUsername : '';
  const [username, setUsername] = useState(suggestion);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AuthOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);

  const failure = outcome?.kind === 'error' ? outcome : null;
  const waitSeconds = useRetryCountdown(failure?.retryAfterSec ?? null, attempt);
  useFocusWhen(alertRef, failure ? attempt : 0);

  const normalized = normalizeUsernameInput(username);
  const livePreview = normalized.length > 0 ? normalized : USERNAME_EXAMPLE;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const problem = usernameProblem(username);
    setFieldError(problem);
    if (problem) {
      inputRef.current?.focus();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setOutcome(null);
    const result = await postAuth('onboarding', AUTH_ENDPOINTS.onboarding, { username: normalized, ...(destination ? { next: destination } : {}) });
    if (result.kind === 'navigate') {
      // The server answered ready and named a destination. The orientation is shown first,
      // rendered from the saved account; it links onward to the home the server named.
      window.location.assign(destination ? result.to : ORIENTATION_PATH);
      return;
    }
    inFlight.current = false;
    setPending(false);
    setAttempt((current) => current + 1);
    setOutcome(
      result.kind === 'error'
        ? result
        : { kind: 'error', code: 'unexpected', message: errorWording('onboarding', 'unexpected', null), retryAfterSec: null },
    );
  }

  const failureText =
    failure?.code === 'rate_limited' ? errorWording('onboarding', 'rate_limited', waitSeconds) : failure?.message;

  return (
    <form onSubmit={onSubmit} noValidate aria-busy={pending || undefined} className={styles.form}>
      {failure ? (
        <AuthNotice tone="danger" role="alert" focusRef={alertRef}>
          <p>
            <b>
              {isUncertainOutcome(failure.code)
                ? 'Saving the username did not finish.'
                : failure.code === 'username_taken'
                  ? 'That username is not available.'
                  : failure.code === 'session_expired'
                    ? 'Your sign-in has ended.'
                    : failure.code === 'rate_limited'
                      ? 'Too many attempts.'
                      : 'The username was not saved.'}
            </b>
          </p>
          <p>{failureText}</p>
          {isUncertainOutcome(failure.code) ? (
            <p>
              <a href={orientationPath} className={styles.link}>
                Reload this page
              </a>{' '}
              to see whether it was saved. What you typed is kept below if you need to choose again.
            </p>
          ) : failure.code === 'session_expired' ? (
            <p>
              <Link href={authReturnEntry('/auth/sign-in', destination)} className={styles.link}>
                Sign in again
              </Link>
              ; this step is shown again afterwards.
            </p>
          ) : (
            <p>What you typed is kept below.</p>
          )}
        </AuthNotice>
      ) : null}

      <TextField
        id="onboarding-username"
        name="username"
        label="Username"
        autoComplete="username"
        hint={`3 to ${USERNAME_MAX} characters: lowercase letters, numbers and underscores, starting with a letter. For example ${USERNAME_EXAMPLE}.`}
        value={username}
        onChange={(value) => {
          setUsername(value);
          if (fieldError) setFieldError(null);
        }}
        error={fieldError}
        inputRef={inputRef}
      />
      <p className={styles.hint} aria-live="polite">
        Your public profile will be <code className={styles.preview}>tanduna.com/u/{livePreview}</code>
        {normalized.length === 0 ? ' once you choose a name.' : '.'}
      </p>

      <AuthSubmit pending={pending} pendingLabel="Saving…" disabled={waitSeconds > 0}>
        {waitSeconds > 0 ? `Try again in ${waitSeconds}s` : 'Save username and continue'}
      </AuthSubmit>

      <p className={styles.fine}>
        Signed in as <b>{email}</b>. The username is saved only when the server confirms it; until then your account
        keeps its provisional name.
      </p>
    </form>
  );
}
