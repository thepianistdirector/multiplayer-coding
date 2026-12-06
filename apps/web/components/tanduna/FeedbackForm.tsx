'use client';

import { useEffect, useId, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import {
  EMAIL_MAX,
  MESSAGE_MAX,
  isThrottled,
  reduceFeedback,
  toPayload,
  type FeedbackEvent,
  type FeedbackSnapshot,
  type FeedbackState,
  type UnconfirmedReason,
} from './feedbackState';
import { postJson } from './feedbackTransport';
import styles from './FeedbackForm.module.css';

interface Props {
  state: FeedbackState;
  setState: Dispatch<SetStateAction<FeedbackState>>;
  onRequestClose: () => void;
}

/**
 * Feedback form body. The dialog shell above it owns the "Feedback" heading and
 * the dialog element. State is owned by the caller so the dialog can close at any
 * moment without losing the draft or an in-flight outcome: `setState` still
 * lands after this component unmounts, and every response is applied against the
 * request's own nonce and phase, so stale or late answers are ignored.
 */
export function FeedbackForm({ state, setState, onRequestClose }: Props) {
  const id = useId();
  const dispatch = (event: FeedbackEvent) => setState((s) => reduceFeedback(s, event));
  // Re-render once a Retry-After window elapses so Send/Check/Retry re-enable without polling.
  const [, setTick] = useState(0);
  const throttledUntil = state.phase === 'editing' || state.phase === 'unconfirmed' ? state.throttledUntil : null;
  useEffect(() => {
    if (throttledUntil === null) return;
    const wait = throttledUntil - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => setTick((t) => t + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [throttledUntil]);

  const send = async (snapshot: FeedbackSnapshot) => {
    const result = await postJson('/api/v1/feedback', toPayload(snapshot));
    dispatch({ type: 'submitted', nonce: snapshot.nonce, result });
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (state.phase !== 'editing') return;
    const next = reduceFeedback(state, { type: 'submit' });
    setState(next);
    if (next.phase === 'sending') void send(next.snapshot);
  };

  const onCheck = async () => {
    if (state.phase !== 'unconfirmed') return;
    const next = reduceFeedback(state, { type: 'check' });
    if (next === state) return;
    setState(next);
    const { nonce } = state.snapshot;
    const result = await postJson('/api/v1/feedback/status', { nonce });
    dispatch({ type: 'checked', nonce, result });
  };

  const onRetry = () => {
    if (state.phase !== 'unconfirmed') return;
    const next = reduceFeedback(state, { type: 'retry' });
    if (next.phase !== 'sending') return;
    setState(next);
    void send(next.snapshot);
  };

  const onAcknowledge = () => {
    dispatch({ type: 'acknowledge' });
    onRequestClose();
  };

  const throttled = isThrottled(state);

  if (state.phase === 'sent') {
    return (
      <>
        <div className="td-notice" data-tone="success" role="status">
          <p>
            <b>Sent.</b>
          </p>
        </div>
        <div className={`td-form-actions ${styles.actions}`}>
          <button type="button" className="td-btn td-btn-primary" onClick={onAcknowledge} autoFocus>
            Close
          </button>
        </div>
      </>
    );
  }

  if (state.phase === 'sending' || state.phase === 'unconfirmed') {
    const pending = state.phase === 'unconfirmed' ? state : null;
    const { snapshot } = state;
    return (
      <>
        {pending ? (
          <div className="td-notice" data-tone={pending.reason === 'not-found' ? 'danger' : undefined} role="alert">
            <p>
              <b>{pending.reason === 'not-found' ? 'Missing.' : 'Pending.'}</b> {explain(pending.reason)}
            </p>
            {pending.notice ? <p>{pending.notice}</p> : null}
          </div>
        ) : (
          <p className="td-hint" role="status">
            Sending…
          </p>
        )}
        <div className="td-field">
          <span className="td-label">Message</span>
          <pre className={styles.snapshot} aria-label="Submitted message">
            {snapshot.message}
          </pre>
          {snapshot.email.trim() ? <p className="td-hint">Email: {snapshot.email}</p> : null}
        </div>
        <div className={`td-form-actions ${styles.actions}`}>
          <button type="button" className="td-btn td-btn-ghost" onClick={onRequestClose}>
            Cancel
          </button>
          {pending?.reason === 'not-found' ? (
            <button type="button" className="td-btn td-btn-primary" onClick={onRetry} disabled={pending.checking || throttled}>
              Retry
            </button>
          ) : null}
          {pending ? (
            <button type="button" className="td-btn" onClick={() => void onCheck()} disabled={pending.checking || throttled}>
              {pending.checking ? 'Checking…' : 'Check'}
            </button>
          ) : null}
        </div>
      </>
    );
  }

  const { draft, fieldErrors, notice } = state;
  const messageId = `${id}-message`;
  const emailId = `${id}-email`;
  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      {notice ? (
        <div className="td-notice" data-tone="danger" role="alert">
          <p>{notice}</p>
        </div>
      ) : null}
      <div className="td-field">
        <label className="td-label" htmlFor={messageId}>
          Message
        </label>
        <textarea
          id={messageId}
          name="message"
          className={`td-input ${styles.textarea}`}
          value={draft.message}
          onChange={(e) => dispatch({ type: 'edit', field: 'message', value: e.target.value })}
          maxLength={MESSAGE_MAX}
          required
          autoFocus
          aria-invalid={fieldErrors.message ? 'true' : undefined}
          aria-describedby={fieldErrors.message ? `${messageId}-error` : undefined}
        />
        {fieldErrors.message ? (
          <p id={`${messageId}-error`} className="td-error">
            {fieldErrors.message}
          </p>
        ) : null}
      </div>
      <div className="td-field">
        <label className="td-label" htmlFor={emailId}>
          Email (optional)
        </label>
        <input
          id={emailId}
          name="email"
          type="email"
          className="td-input"
          value={draft.email}
          onChange={(e) => dispatch({ type: 'edit', field: 'email', value: e.target.value })}
          maxLength={EMAIL_MAX}
          autoComplete="email"
          aria-invalid={fieldErrors.email ? 'true' : undefined}
          aria-describedby={fieldErrors.email ? `${emailId}-error` : undefined}
        />
        {fieldErrors.email ? (
          <p id={`${emailId}-error`} className="td-error">
            {fieldErrors.email}
          </p>
        ) : null}
      </div>
      <p className={styles.privacy}>Sent privately to maintainers. Email is optional.</p>
      <div className={`td-form-actions ${styles.actions}`}>
        <button type="button" className="td-btn td-btn-ghost" onClick={onRequestClose}>
          Cancel
        </button>
        <button type="submit" className="td-btn td-btn-primary" disabled={throttled}>
          Send
        </button>
      </div>
    </form>
  );
}

function explain(reason: UnconfirmedReason): string {
  switch (reason) {
    case 'transport':
      return 'No reply from the server. Use Check before sending again.';
    case 'pending':
      return 'Not confirmed. It may stay pending; use Check to ask again.';
    case 'unavailable':
      return 'The server was unavailable. It may still have the report; use Check.';
    case 'conflict':
      return 'The server already has this submission. Use Check.';
    case 'not-found':
      return 'The server has no record of it. Retry sends the same message again.';
    case 'unknown':
      return 'Unexpected reply. Use Check.';
  }
}
