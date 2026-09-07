/**
 * Pure state for the public Feedback form. No React, no fetch, no storage:
 * the form component translates HTTP results into `FeedbackResult` values and
 * feeds them here, so every outcome rule below is unit-testable in node.
 *
 * Contract (implemented by root): POST /api/v1/feedback {nonce,message,email?}
 * and POST /api/v1/feedback/status {nonce}. Closed response
 * {nonce,status:'SENT'|'PENDING'|'REJECTED'|'NOT_FOUND'}; 200 SENT, 202 PENDING,
 * 422 REJECTED, 404 NOT_FOUND. Errors carry {error:{code,message}}:
 * 400 or 413 INVALID_INPUT, 404 NOT_FOUND (native backend throws, so a status check for
 * an unknown nonce answers this generic shape), 409 conflict, 429 THROTTLED,
 * 503 UNAVAILABLE. Root canonicalizes the nonce to lowercase.
 *
 * The server may have committed the claim before it talks to GitHub, and it has
 * no background delivery, so anything that is not a closed answer is
 * "unconfirmed": the submitted snapshot and its nonce are kept, nothing is
 * re-sent blindly, and a new nonce is never minted on uncertainty.
 */

export const MESSAGE_MAX = 4000;
export const EMAIL_MAX = 254;

export interface FeedbackDraft {
  message: string;
  email: string;
}

export interface FeedbackSnapshot extends FeedbackDraft {
  nonce: string;
}

export type UnconfirmedReason =
  | 'transport' // request left the browser; no response arrived
  | 'pending' // server answered PENDING (202); it may stay that way
  | 'unavailable' // 503 after a possible write
  | 'conflict' // 409: the nonce is already known to the server
  | 'not-found' // status says no receipt is saved for this nonce
  | 'unknown'; // unparseable body, unexpected code, or nonce mismatch

export type FeedbackState =
  | {
      phase: 'editing';
      draft: FeedbackDraft;
      /** Nonce that the next Send will use. */
      nonce: string;
      fieldErrors: Partial<Record<keyof FeedbackDraft, string>>;
      /** Server-side outcome that returned the person to editing (400/422/429). */
      notice: string | null;
      /** Epoch ms before which Send stays disabled (429 Retry-After). */
      throttledUntil: number | null;
    }
  | {
      phase: 'sending';
      snapshot: FeedbackSnapshot;
      /** True when this POST is an explicit Retry of an earlier, unconfirmed submission. */
      recovery: boolean;
    }
  | {
      phase: 'unconfirmed';
      snapshot: FeedbackSnapshot;
      reason: UnconfirmedReason;
      checking: boolean;
      /** Extra sentence from the latest failed check or retry, if any. */
      notice: string | null;
      throttledUntil: number | null;
    }
  | { phase: 'sent'; nonce: string };

export type FeedbackResult =
  | {
      kind: 'http';
      status: number;
      /** Parsed JSON body or `undefined` when the body was not valid JSON. */
      body: unknown;
      /** Raw Retry-After header, seconds or HTTP date, when present. */
      retryAfter?: string | null;
    }
  | { kind: 'transport' };

export type FeedbackEvent =
  | { type: 'edit'; field: keyof FeedbackDraft; value: string }
  | { type: 'submit'; now?: number }
  | { type: 'submitted'; nonce: string; result: FeedbackResult; now?: number }
  | { type: 'check'; now?: number }
  | { type: 'checked'; nonce: string; result: FeedbackResult; now?: number }
  /** Explicit retry of the ORIGINAL nonce and body after NOT_FOUND. */
  | { type: 'retry'; now?: number }
  /** Person closes the confirmation after SENT; the draft is gone by then. */
  | { type: 'acknowledge' };

export type NonceSource = () => string;

const defaultNonce: NonceSource = () => globalThis.crypto.randomUUID().toLowerCase();

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createFeedbackState(nonce: NonceSource = defaultNonce): FeedbackState {
  return editing({ message: '', email: '' }, nonce());
}

function editing(
  draft: FeedbackDraft,
  nonce: string,
  extra: Partial<Extract<FeedbackState, { phase: 'editing' }>> = {},
): FeedbackState {
  return { phase: 'editing', draft, nonce, fieldErrors: {}, notice: null, throttledUntil: null, ...extra };
}

/** Mirrors the native backend: blank-only messages fail, raw length and NUL bytes are checked untrimmed. */
export function validateDraft(draft: FeedbackDraft): Partial<Record<keyof FeedbackDraft, string>> {
  const errors: Partial<Record<keyof FeedbackDraft, string>> = {};
  if (!draft.message.trim()) errors.message = 'Write a message before sending.';
  else if (draft.message.length > MESSAGE_MAX) errors.message = `Keep the message to ${MESSAGE_MAX} characters.`;
  else if (draft.message.includes('\0')) errors.message = 'The message contains an unsupported character.';
  if (draft.email.trim()) {
    if (draft.email.length > EMAIL_MAX) errors.email = `Keep the email to ${EMAIL_MAX} characters.`;
    else if (!EMAIL_SHAPE.test(draft.email)) errors.email = 'Enter a valid email address, or leave it empty.';
  }
  return errors;
}

/** Wire payload: the exact authored bytes plus the nonce. Email only when explicitly given. */
export function toPayload(snapshot: FeedbackSnapshot): { nonce: string; message: string; email?: string } {
  return snapshot.email.trim()
    ? { nonce: snapshot.nonce, message: snapshot.message, email: snapshot.email }
    : { nonce: snapshot.nonce, message: snapshot.message };
}

export function parseRetryAfter(value: string | null | undefined, now: number): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return now + seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(date, now);
}

type Closed = 'SENT' | 'PENDING' | 'REJECTED' | 'NOT_FOUND';

function sameNonce(echoed: unknown, nonce: string): boolean {
  return typeof echoed === 'string' && echoed.toLowerCase() === nonce.toLowerCase();
}

/** Reads a closed response body; `null` when it is not one for this nonce. */
function closedStatus(body: unknown, nonce: string): Closed | null {
  if (!body || typeof body !== 'object') return null;
  const { status, nonce: echoed } = body as { status?: unknown; nonce?: unknown };
  if (!sameNonce(echoed, nonce)) return null;
  return status === 'SENT' || status === 'PENDING' || status === 'REJECTED' || status === 'NOT_FOUND' ? status : null;
}

/** Reads the generic error envelope {error:{code}}; `null` when absent. */
export function errorCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const { error } = body as { error?: unknown };
  if (!error || typeof error !== 'object') return null;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : null;
}

function unconfirmed(
  snapshot: FeedbackSnapshot,
  reason: UnconfirmedReason,
  notice: string | null = null,
  throttledUntil: number | null = null,
): FeedbackState {
  return { phase: 'unconfirmed', snapshot, reason, checking: false, notice, throttledUntil };
}

const REJECTED_NOTICE = 'Rejected. No issue was created. Edit and send again if you like.';
const STILL_UNCONFIRMED = 'Still unconfirmed.';

function rejected(snapshot: FeedbackSnapshot, nonce: NonceSource): FeedbackState {
  // Terminal, known outcome: no issue was created. Text stays editable; a fresh nonce is used only on an intentional new Send.
  return editing({ message: snapshot.message, email: snapshot.email }, nonce(), { notice: REJECTED_NOTICE });
}

function throttledNotice(until: number | null, now: number, what: string): string {
  return until ? `Too many ${what} right now. Try again in ${waitLabel(until, now)}.` : `Too many ${what} right now. Try again in a moment.`;
}

function blocked(throttledUntil: number | null, now: number | undefined): boolean {
  return throttledUntil !== null && (now ?? Date.now()) < throttledUntil;
}

export function reduceFeedback(state: FeedbackState, event: FeedbackEvent, nonce: NonceSource = defaultNonce): FeedbackState {
  switch (event.type) {
    case 'edit': {
      if (state.phase !== 'editing') return state; // immutable while sending or unconfirmed
      const draft = { ...state.draft, [event.field]: event.value };
      const fieldErrors = { ...state.fieldErrors };
      delete fieldErrors[event.field];
      return { ...state, draft, fieldErrors };
    }
    case 'submit': {
      if (state.phase !== 'editing' || blocked(state.throttledUntil, event.now)) return state;
      const fieldErrors = validateDraft(state.draft);
      if (Object.keys(fieldErrors).length) return { ...state, fieldErrors };
      return { phase: 'sending', snapshot: { ...state.draft, nonce: state.nonce }, recovery: false };
    }
    case 'submitted': {
      if (state.phase !== 'sending' || !sameNonce(event.nonce, state.snapshot.nonce)) return state; // stale response
      return afterSubmit(state.snapshot, state.recovery, event.result, event.now ?? Date.now(), nonce);
    }
    case 'check': {
      if (state.phase !== 'unconfirmed' || state.checking || blocked(state.throttledUntil, event.now)) return state;
      return { ...state, checking: true, notice: null };
    }
    case 'checked': {
      if (state.phase !== 'unconfirmed' || !state.checking || !sameNonce(event.nonce, state.snapshot.nonce)) return state;
      return afterCheck(state, event.result, event.now ?? Date.now(), nonce);
    }
    case 'retry': {
      if (state.phase !== 'unconfirmed' || state.reason !== 'not-found' || state.checking || blocked(state.throttledUntil, event.now))
        return state;
      return { phase: 'sending', snapshot: state.snapshot, recovery: true }; // same nonce, same body
    }
    case 'acknowledge': {
      if (state.phase !== 'sent') return state;
      return createFeedbackState(nonce);
    }
  }
}

function afterSubmit(
  snapshot: FeedbackSnapshot,
  recovery: boolean,
  result: FeedbackResult,
  now: number,
  nonce: NonceSource,
): FeedbackState {
  if (result.kind === 'transport') return unconfirmed(snapshot, 'transport');
  const closed = closedStatus(result.body, snapshot.nonce);
  const code = errorCode(result.body);
  const draft = { message: snapshot.message, email: snapshot.email };
  switch (result.status) {
    case 200:
      return closed === 'SENT' ? { phase: 'sent', nonce: snapshot.nonce } : unconfirmed(snapshot, 'unknown');
    case 202:
      return unconfirmed(snapshot, 'pending'); // never treat 202 as sent
    case 422:
      return closed === 'REJECTED' ? rejected(snapshot, nonce) : unconfirmed(snapshot, 'unknown');
    case 400:
    case 413:
      if (code !== 'INVALID_INPUT') return unconfirmed(snapshot, 'unknown');
      // A Retry can be refused while the original POST is still in flight; the original may yet be filed.
      if (recovery) return unconfirmed(snapshot, 'unknown', 'Retry was refused. Check the original.');
      return editing(draft, snapshot.nonce, { notice: 'Not accepted as written. Nothing was sent.' });
    case 409:
      return unconfirmed(snapshot, 'conflict');
    case 429: {
      if (code !== 'THROTTLED') return unconfirmed(snapshot, 'unknown');
      const until = parseRetryAfter(result.retryAfter, now);
      if (recovery) return unconfirmed(snapshot, 'not-found', throttledNotice(until, now, 'retries'), until);
      return editing(draft, snapshot.nonce, { notice: throttledNotice(until, now, 'reports'), throttledUntil: until });
    }
    case 503:
      return unconfirmed(snapshot, 'unavailable');
    default:
      return unconfirmed(snapshot, 'unknown');
  }
}

function afterCheck(
  state: Extract<FeedbackState, { phase: 'unconfirmed' }>,
  result: FeedbackResult,
  now: number,
  nonce: NonceSource,
): FeedbackState {
  const { snapshot } = state;
  if (result.kind === 'transport') return unconfirmed(snapshot, state.reason, 'Could not reach the server.');
  const closed = closedStatus(result.body, snapshot.nonce);
  const code = errorCode(result.body);
  switch (result.status) {
    case 200:
      return closed === 'SENT' ? { phase: 'sent', nonce: snapshot.nonce } : unconfirmed(snapshot, 'unknown', STILL_UNCONFIRMED);
    case 202:
      return unconfirmed(snapshot, 'pending');
    case 422:
      return closed === 'REJECTED' ? rejected(snapshot, nonce) : unconfirmed(snapshot, 'unknown', STILL_UNCONFIRMED);
    case 404:
      return closed === 'NOT_FOUND' || code === 'NOT_FOUND'
        ? unconfirmed(snapshot, 'not-found')
        : unconfirmed(snapshot, 'unknown', STILL_UNCONFIRMED);
    case 429: {
      if (code !== 'THROTTLED') return unconfirmed(snapshot, state.reason, STILL_UNCONFIRMED);
      const until = parseRetryAfter(result.retryAfter, now);
      return unconfirmed(snapshot, state.reason, throttledNotice(until, now, 'checks'), until);
    }
    default:
      return unconfirmed(snapshot, state.reason, STILL_UNCONFIRMED);
  }
}

function waitLabel(until: number, now: number): string {
  const seconds = Math.max(1, Math.ceil((until - now) / 1000));
  return seconds < 90 ? `${seconds}s` : `${Math.ceil(seconds / 60)} min`;
}

/** Whether Send, Check or Retry must stay disabled right now. */
export function isThrottled(state: FeedbackState, now = Date.now()): boolean {
  return (state.phase === 'editing' || state.phase === 'unconfirmed') && state.throttledUntil !== null && now < state.throttledUntil;
}
