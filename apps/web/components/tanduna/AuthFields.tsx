'use client';

import Link from 'next/link';
import { useEffect, useId, useState, type ReactNode, type RefObject } from 'react';
import styles from './AuthForms.module.css';

/*
 * Form primitives for the account screens. Every input is a real, labelled
 * control with its hint and error connected through aria-describedby; the error
 * text is next to the field and the field is marked invalid. Buttons are 40px
 * tall and full width, as on the reference login page.
 */

function describedBy(...ids: Array<string | undefined>): string | undefined {
  const joined = ids.filter((id): id is string => Boolean(id)).join(' ');
  return joined.length > 0 ? joined : undefined;
}

export function TextField({
  id,
  name,
  label,
  value,
  onChange,
  error,
  hint,
  type = 'text',
  autoComplete,
  inputMode,
  inputRef,
  disabled = false,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null | undefined;
  hint?: string | undefined;
  type?: 'text' | 'email';
  autoComplete?: string | undefined;
  inputMode?: 'email' | 'text' | undefined;
  inputRef?: RefObject<HTMLInputElement | null> | undefined;
  disabled?: boolean;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`td-input ${styles.input ?? ''}`}
        autoComplete={autoComplete}
        inputMode={inputMode}
        autoCapitalize={type === 'email' ? 'none' : undefined}
        spellCheck={type === 'email' ? false : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hintId, errorId)}
        disabled={disabled}
        required
      />
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  error,
  hint,
  autoComplete,
  inputRef,
  disabled = false,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null | undefined;
  hint?: string | undefined;
  autoComplete: 'current-password' | 'new-password';
  inputRef?: RefObject<HTMLInputElement | null> | undefined;
  disabled?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.passwordWrap}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`td-input ${styles.input ?? ''} ${styles.passwordInput ?? ''}`}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(hintId, errorId)}
          disabled={disabled}
          required
        />
        <button
          type="button"
          className={styles.toggle}
          onClick={() => setShown((current) => !current)}
          aria-pressed={shown}
          aria-controls={id}
        >
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A notice that takes focus when it appears, so keyboard and screen-reader users
 * land on the explanation instead of hunting for it. `alert` for failures,
 * `status` for accepted outcomes.
 */
export function AuthNotice({
  tone,
  role,
  focusRef,
  children,
}: {
  tone: 'danger' | 'success' | 'accent' | 'neutral';
  role: 'alert' | 'status';
  focusRef?: RefObject<HTMLDivElement | null> | undefined;
  children: ReactNode;
}) {
  return (
    <div ref={focusRef} tabIndex={-1} role={role} className={`td-notice ${styles.notice ?? ''}`} data-tone={tone}>
      {children}
    </div>
  );
}

/** Full-width primary button. Disabled while a request is in flight; the wait is announced once. */
export function AuthSubmit({
  pending,
  pendingLabel,
  disabled = false,
  children,
}: {
  pending: boolean;
  pendingLabel: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <button type="submit" className={`td-btn td-btn-hero ${styles.submit ?? ''}`} disabled={pending || disabled}>
        {pending ? pendingLabel : children}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {pending ? pendingLabel : ''}
      </span>
    </>
  );
}

/**
 * Provider entry. A plain anchor on purpose: the browser leaves the site for the
 * provider and returns to the callback screen. Nothing is fetched here.
 */
export function ProviderButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className={`td-btn td-btn-lg ${styles.provider ?? ''}`}>
      {children}
    </a>
  );
}

export function Divider({ label = 'or' }: { label?: string }) {
  return (
    <div className={styles.divider} role="presentation">
      <span />
      <span className={styles.dividerLabel}>{label}</span>
      <span />
    </div>
  );
}

/** Secondary links under a form: create account, reset password, back to sign in. */
export function FormLinks({ children }: { children: ReactNode }) {
  return <div className={styles.links}>{children}</div>;
}

export function FormLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={styles.link}>
      {children}
    </Link>
  );
}

/** Panel shown in place of a form once the server has accepted a request. */
export function OutcomePanel({
  title,
  id,
  focusRef,
  children,
}: {
  title: string;
  id?: string;
  focusRef?: RefObject<HTMLDivElement | null> | undefined;
  children: ReactNode;
}) {
  const generated = useId();
  const headingId = id ?? `${generated}-title`;
  return (
    <div ref={focusRef} tabIndex={-1} role="status" aria-labelledby={headingId} className={styles.panel}>
      <h2 id={headingId} className={styles.panelTitle}>
        {title}
      </h2>
      {children}
    </div>
  );
}

/** Buttons and links laid out under a panel. */
export function PanelActions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}

/**
 * Seconds remaining before another attempt is allowed after a 429. Counts down
 * once per second; a new `key` (a new failure) restarts it.
 */
export function useRetryCountdown(retryAfterSec: number | null, key: number): number {
  const [remaining, setRemaining] = useState(retryAfterSec ?? 0);
  useEffect(() => {
    setRemaining(retryAfterSec ?? 0);
    if (!retryAfterSec || retryAfterSec <= 0) return;
    const timer = window.setInterval(() => {
      setRemaining((current) => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAfterSec, key]);
  return remaining;
}

/** Moves focus to an element whenever `signal` changes to a truthy value. */
export function useFocusWhen(ref: RefObject<HTMLElement | null>, signal: unknown): void {
  useEffect(() => {
    if (signal) ref.current?.focus();
  }, [ref, signal]);
}
