'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  AUTH_ENDPOINTS,
  emailProblem,
  errorWording,
  isUncertainOutcome,
  postAuth,
  type AuthOutcome,
} from './AuthContract';
import {
  AuthNotice,
  AuthSubmit,
  FormLink,
  FormLinks,
  OutcomePanel,
  PanelActions,
  TextField,
  useFocusWhen,
  useRetryCountdown,
} from './AuthFields';
import styles from './AuthForms.module.css';

/**
 * Password recovery request. The server answers 202 whether or not an account
 * exists, so the accepted state is worded neutrally and never confirms an
 * account. Rendered only in `supabase` mode.
 */
export function AuthRecoverForm() {
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AuthOutcome | null>(null);
  const [acceptedEmail, setAcceptedEmail] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const failure = outcome?.kind === 'error' ? outcome : null;
  const waitSeconds = useRetryCountdown(failure?.retryAfterSec ?? null, attempt);
  useFocusWhen(alertRef, failure ? attempt : 0);
  useFocusWhen(panelRef, acceptedEmail);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const problem = emailProblem(email);
    setFieldError(problem);
    if (problem) {
      emailRef.current?.focus();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setOutcome(null);
    const result = await postAuth('recover', AUTH_ENDPOINTS.recover, { email: email.trim() });
    inFlight.current = false;
    setPending(false);
    setAttempt((current) => current + 1);
    if (result.kind === 'accepted' || result.kind === 'confirmation_required') {
      setAcceptedEmail(email.trim());
      return;
    }
    if (result.kind === 'navigate') {
      window.location.assign(result.to);
      return;
    }
    setOutcome(result);
  }

  if (acceptedEmail) {
    return (
      <>
        <OutcomePanel title="Check your email" focusRef={panelRef}>
          <p>
            If an account exists for <b>{acceptedEmail}</b>, a link to get back in is on its way. Open it on this
            device; it returns you to Tanduna.
          </p>
          <p>For your privacy this message is the same whether or not an account exists.</p>
          <PanelActions>
            <button
              type="button"
              className="td-btn"
              onClick={() => {
                setAcceptedEmail(null);
                setOutcome(null);
              }}
            >
              Use a different email
            </button>
            <FormLink href="/auth/sign-in">Back to sign in</FormLink>
          </PanelActions>
        </OutcomePanel>
      </>
    );
  }

  const failureText =
    failure?.code === 'rate_limited' ? errorWording('recover', 'rate_limited', waitSeconds) : failure?.message;

  return (
    <form
      action={AUTH_ENDPOINTS.recover}
      method="post"
      onSubmit={onSubmit}
      noValidate
      aria-busy={pending || undefined}
      className={styles.form}
    >
      {failure ? (
        <AuthNotice tone="danger" role="alert" focusRef={alertRef}>
          <p>
            <b>
              {isUncertainOutcome(failure.code)
                ? 'The request did not finish.'
                : failure.code === 'rate_limited'
                  ? 'Too many attempts.'
                  : 'The request was not sent.'}
            </b>
          </p>
          <p>{failureText}</p>
          <p>Your email is kept below.</p>
        </AuthNotice>
      ) : null}

      <TextField
        id="recover-email"
        name="email"
        label="Email"
        type="email"
        inputMode="email"
        autoComplete="email"
        hint="The address you signed up with."
        value={email}
        onChange={(value) => {
          setEmail(value);
          if (fieldError) setFieldError(null);
        }}
        error={fieldError}
        inputRef={emailRef}
      />

      <AuthSubmit pending={pending} pendingLabel="Sending…" disabled={waitSeconds > 0}>
        {waitSeconds > 0 ? `Try again in ${waitSeconds}s` : 'Send recovery link'}
      </AuthSubmit>

      <FormLinks>
        <FormLink href="/auth/sign-in">Back to sign in</FormLink>
        <FormLink href="/auth/sign-up">Create an account</FormLink>
      </FormLinks>
    </form>
  );
}
