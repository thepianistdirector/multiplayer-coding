'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  AUTH_ENDPOINTS,
  emailProblem,
  errorWording,
  isUncertainOutcome,
  passwordProblem,
  postAuth,
  type AuthOutcome,
} from './AuthContract';
import {
  AuthNotice,
  AuthSubmit,
  Divider,
  FormLink,
  FormLinks,
  OutcomePanel,
  PanelActions,
  PasswordField,
  ProviderButton,
  TextField,
  useFocusWhen,
  useRetryCountdown,
} from './AuthFields';
import { authReturnEntry, conversationReturnPath } from '../../lib/auth-return';
import styles from './AuthForms.module.css';

/**
 * Account creation on the planned sign-up endpoint. The server answers with
 * 202 confirmation_required (an email link must be opened), an authenticated
 * response (followed as a navigation), or an error shown in place with both
 * fields kept. Rendered only when the server runs in `supabase` mode; the page
 * shows an explanation instead in local mode.
 */
export function AuthSignUpForm({ nextPath = null }: { nextPath?: string | null }) {
  const destination = conversationReturnPath(nextPath);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email: string | null; password: string | null }>({
    email: null,
    password: null,
  });
  const [outcome, setOutcome] = useState<AuthOutcome | null>(null);
  const [confirmedEmail, setConfirmedEmail] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const failure = outcome?.kind === 'error' ? outcome : null;
  const waitSeconds = useRetryCountdown(failure?.retryAfterSec ?? null, attempt);
  useFocusWhen(alertRef, failure ? attempt : 0);
  useFocusWhen(panelRef, confirmedEmail);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const problems = { email: emailProblem(email), password: passwordProblem(password, 'sign_up') };
    setFieldErrors(problems);
    if (problems.email || problems.password) {
      (problems.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setOutcome(null);
    const result = await postAuth('sign_up', AUTH_ENDPOINTS.signUp, { email: email.trim(), password, ...(destination ? { next: destination } : {}) });
    if (result.kind === 'navigate') {
      window.location.assign(result.to);
      return;
    }
    inFlight.current = false;
    setPending(false);
    setAttempt((current) => current + 1);
    if (result.kind === 'confirmation_required') {
      setConfirmedEmail(email.trim());
      setPassword('');
      return;
    }
    setOutcome(result);
  }

  if (confirmedEmail) {
    return (
      <>
        <OutcomePanel title="Check your email" focusRef={panelRef}>
          <p>
            A confirmation link was sent to <b>{confirmedEmail}</b>. Open it on this device to finish creating your
            account; the link returns you to Tanduna and signs you in.
          </p>
          {destination ? <p>Open the link in this browser within 10 minutes to return to the conversation after choosing your username. On another device, open the conversation again after signing in.</p> : null}
          <p>If it does not arrive within a few minutes, check your spam folder. To request another link for the same address, choose “Try again with this email”, re-enter your password and select Create account.</p>
          <PanelActions>
            <button
              type="button"
              className="td-btn"
              onClick={() => {
                setConfirmedEmail(null);
                setOutcome(null);
              }}
            >
              Try again with this email
            </button>
            <FormLink href={authReturnEntry('/auth/sign-in', destination)}>Back to sign in</FormLink>
          </PanelActions>
        </OutcomePanel>
        <p className={styles.fine}>
          Until the link is opened, the account cannot sign in. Nothing else was created and nothing was charged.
        </p>
      </>
    );
  }

  const failureText =
    failure?.code === 'rate_limited' ? errorWording('sign_up', 'rate_limited', waitSeconds) : failure?.message;

  return (
    <>
      <form
        action={AUTH_ENDPOINTS.signUp}
        method="post"
        onSubmit={onSubmit}
        noValidate
        aria-busy={pending || undefined}
        className={styles.form}
      >
        {destination ? <input type="hidden" name="next" value={destination} /> : null}
        {failure ? (
          <AuthNotice tone="danger" role="alert" focusRef={alertRef}>
            <p>
              <b>
                {isUncertainOutcome(failure.code)
                  ? 'Account creation did not finish.'
                  : failure.code === 'account_exists'
                    ? 'This email already has an account.'
                    : failure.code === 'rate_limited'
                      ? 'Too many attempts.'
                      : 'The account was not created.'}
              </b>
            </p>
            <p>{failureText}</p>
            {failure.code === 'account_exists' ? (
              <p>
                <FormLink href={authReturnEntry('/auth/sign-in', destination)}>Sign in</FormLink> or <FormLink href="/auth/recover">reset the password</FormLink>.
              </p>
            ) : null}
            <p>
              {isUncertainOutcome(failure.code)
                ? 'Your entries are kept below in case you need to try again.'
                : 'Your entries are kept below.'}
            </p>
          </AuthNotice>
        ) : null}

        <TextField
          id="sign-up-email"
          name="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          hint="A confirmation link is sent here."
          value={email}
          onChange={(value) => {
            setEmail(value);
            if (fieldErrors.email) setFieldErrors((current) => ({ ...current, email: null }));
          }}
          error={fieldErrors.email}
          inputRef={emailRef}
        />
        <PasswordField
          id="sign-up-password"
          name="password"
          label="Password"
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

        <AuthSubmit pending={pending} pendingLabel="Creating account…" disabled={waitSeconds > 0}>
          {waitSeconds > 0 ? `Try again in ${waitSeconds}s` : 'Create account'}
        </AuthSubmit>

        <FormLinks>
          <span className={styles.hint}>Already have an account?</span>
          <FormLink href={authReturnEntry('/auth/sign-in', destination)}>Sign in</FormLink>
        </FormLinks>
      </form>

      <Divider />
      <ProviderButton href={authReturnEntry('/api/v1/auth/github', destination)}>Continue with GitHub</ProviderButton>
      <p className={styles.fine}>
        Creating an account is free. It lets you join projects, discuss, vote and download task briefs. It starts no
        plan and publishes nothing.
      </p>
    </>
  );
}
