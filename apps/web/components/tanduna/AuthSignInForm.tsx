'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  AUTH_ENDPOINTS,
  emailProblem,
  errorWording,
  passwordProblem,
  postAuth,
  type AuthMode,
  type AuthOutcome,
} from './AuthContract';
import {
  AuthNotice,
  AuthSubmit,
  Divider,
  FormLink,
  FormLinks,
  PasswordField,
  ProviderButton,
  TextField,
  useFocusWhen,
  useRetryCountdown,
} from './AuthFields';
import { authReturnEntry, conversationReturnPath } from '../../lib/auth-return';
import styles from './AuthForms.module.css';

export type DemoAccount = { email: string; password: string; role: string };

/**
 * Sign-in form on the existing sign-in endpoint. Without JavaScript the form
 * posts as before and the server's 303 lands the person in the workspace. With
 * JavaScript the same request is sent as JSON so a failure is shown in place with
 * both fields kept; a redirect is followed by a full navigation so the new
 * session is read by every server component.
 *
 * In `supabase` mode the GitHub entry and the create/reset links are shown and no
 * seeded account is mentioned. In `local` mode the review accounts are offered as
 * one-click fills instead, because that is the only way to sign in there.
 */
export function AuthSignInForm({ mode, demoAccounts, nextPath = null }: { mode: AuthMode; demoAccounts: DemoAccount[] | null; nextPath?: string | null }) {
  const destination = conversationReturnPath(nextPath);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email: string | null; password: string | null }>({
    email: null,
    password: null,
  });
  const [outcome, setOutcome] = useState<AuthOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);

  const failure = outcome?.kind === 'error' ? outcome : null;
  const waitSeconds = useRetryCountdown(failure?.retryAfterSec ?? null, attempt);
  useFocusWhen(alertRef, failure ? attempt : 0);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const problems = { email: emailProblem(email), password: passwordProblem(password, 'sign_in') };
    setFieldErrors(problems);
    if (problems.email || problems.password) {
      (problems.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    inFlight.current = true;
    setPending(true);
    setOutcome(null);
    const result = await postAuth('sign_in', AUTH_ENDPOINTS.signIn, { email: email.trim(), password, ...(destination ? { next: destination } : {}) });
    if (result.kind === 'navigate') {
      // Full navigation: the session cookie set by the response must reach the server components.
      window.location.assign(result.to);
      return;
    }
    inFlight.current = false;
    setPending(false);
    setAttempt((current) => current + 1);
    setOutcome(result);
  }

  const failureText =
    failure?.code === 'rate_limited' ? errorWording('sign_in', 'rate_limited', waitSeconds) : failure?.message;

  return (
    <>
      <form
        action={AUTH_ENDPOINTS.signIn}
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
                {failure.code === 'invalid_credentials'
                  ? 'Those details did not match.'
                  : failure.code === 'rate_limited'
                    ? 'Too many attempts.'
                    : 'Sign-in did not go through.'}
              </b>
            </p>
            <p>{failureText}</p>
            {failure.code === 'invalid_credentials' && mode === 'supabase' ? (
              <p>
                <FormLink href="/auth/recover">Reset your password</FormLink> if you have lost it.
              </p>
            ) : null}
          </AuthNotice>
        ) : null}

        <TextField
          id="sign-in-email"
          name="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            if (fieldErrors.email) setFieldErrors((current) => ({ ...current, email: null }));
          }}
          error={fieldErrors.email}
          inputRef={emailRef}
        />
        <PasswordField
          id="sign-in-password"
          name="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: null }));
          }}
          error={fieldErrors.password}
          inputRef={passwordRef}
        />

        <AuthSubmit pending={pending} pendingLabel="Signing in…" disabled={waitSeconds > 0}>
          {waitSeconds > 0 ? `Try again in ${waitSeconds}s` : 'Continue'}
        </AuthSubmit>

        {mode === 'supabase' ? (
          <FormLinks>
            <FormLink href="/auth/recover">Forgot your password?</FormLink>
            <FormLink href={authReturnEntry('/auth/sign-up', destination)}>Create an account</FormLink>
          </FormLinks>
        ) : null}
      </form>

      {mode === 'supabase' ? (
        <>
          <Divider />
          <ProviderButton href={authReturnEntry('/api/v1/auth/github', destination)}>Continue with GitHub</ProviderButton>
          <p className={styles.fine}>
            GitHub sign-in opens GitHub, then returns here. Tanduna receives your GitHub identity only; it never asks
            for your provider keys or browser cookies.
          </p>
        </>
      ) : null}

      {mode === 'local' && demoAccounts && demoAccounts.length > 0 ? (
        <DemoAccounts
          accounts={demoAccounts}
          selectedEmail={email}
          onPick={(account) => {
            setEmail(account.email);
            setPassword(account.password);
            setFieldErrors({ email: null, password: null });
            setOutcome(null);
            passwordRef.current?.form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
          }}
        />
      ) : null}
    </>
  );
}

/** Seeded review accounts, only in local mode. Picking one fills both fields; nothing is submitted. */
function DemoAccounts({
  accounts,
  selectedEmail,
  onPick,
}: {
  accounts: DemoAccount[];
  selectedEmail: string;
  onPick: (account: DemoAccount) => void;
}) {
  const password = accounts[0]?.password ?? '';
  return (
    <section className={styles.demo} aria-labelledby="demo-accounts-title">
      <h2 id="demo-accounts-title" className={styles.demoHead}>
        Local review mode
      </h2>
      <p className={styles.demoText}>
        This server signs in seeded review accounts only. Pick one to fill the form; the shared password is{' '}
        <code>{password}</code>.
      </p>
      <ul className={styles.demoList}>
        {accounts.map((account) => (
          <li key={account.email}>
            <button
              type="button"
              className={styles.demoButton}
              onClick={() => onPick(account)}
              aria-pressed={selectedEmail === account.email}
            >
              <span className={styles.demoEmail}>{account.email}</span>
              <span className={styles.demoRole}>{account.role}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
