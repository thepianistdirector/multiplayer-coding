import { describe, expect, it } from 'vitest';
import {
  createFeedbackState,
  errorCode,
  isThrottled,
  reduceFeedback,
  toPayload,
  validateDraft,
  type FeedbackResult,
  type FeedbackState,
} from '../components/tanduna/feedbackState';

let counter = 0;
const nonce = () => `nonce-${++counter}`;
const reduce = (state: FeedbackState, event: Parameters<typeof reduceFeedback>[1]) => reduceFeedback(state, event, nonce);
const http = (status: number, body?: unknown, retryAfter?: string): FeedbackResult => ({ kind: 'http', status, body, retryAfter });
const err = (code: string) => ({ error: { code, message: `${code}.` } });

function sending(message = 'The poll page cuts off option titles.', email = '') {
  let state = createFeedbackState(nonce);
  state = reduce(state, { type: 'edit', field: 'message', value: message });
  if (email) state = reduce(state, { type: 'edit', field: 'email', value: email });
  state = reduce(state, { type: 'submit' });
  if (state.phase !== 'sending') throw new Error(`expected sending, got ${state.phase}`);
  return state;
}

function snapshotOf(state: FeedbackState) {
  if (state.phase !== 'sending' && state.phase !== 'unconfirmed') throw new Error(`no snapshot in ${state.phase}`);
  return state.snapshot;
}

describe('validation and payload', () => {
  it('requires a non-blank message and bounds raw length like the native backend', () => {
    expect(validateDraft({ message: '   \n', email: '' }).message).toBeTruthy();
    expect(validateDraft({ message: 'x'.repeat(4000), email: '' }).message).toBeUndefined();
    expect(validateDraft({ message: 'x'.repeat(4000) + ' ', email: '' }).message).toMatch(/4000/);
    expect(validateDraft({ message: 'a\0b', email: '' }).message).toBeTruthy();
    expect(validateDraft({ message: 'ok', email: 'not-an-email' }).email).toBeTruthy();
    expect(validateDraft({ message: 'ok', email: 'a@b.co' }).email).toBeUndefined();
    expect(validateDraft({ message: 'ok', email: `${'a'.repeat(250)}@b.co` }).email).toMatch(/254/);
  });
  it('shows field errors on submit and clears them on edit', () => {
    let state = reduce(createFeedbackState(nonce), { type: 'submit' });
    expect(state.phase === 'editing' && state.fieldErrors.message).toBeTruthy();
    state = reduce(state, { type: 'edit', field: 'message', value: 'ok' });
    expect(state.phase === 'editing' && state.fieldErrors.message).toBeUndefined();
  });
  it('sends the exact authored bytes plus nonce, and email only when given', () => {
    const raw = '  keep\n\nmy   spacing  \n';
    const s = sending(raw, 'a@b.co');
    expect(toPayload(s.snapshot)).toEqual({ nonce: s.snapshot.nonce, message: raw, email: 'a@b.co' });
    expect(Object.keys(toPayload(sending('hi').snapshot))).toEqual(['nonce', 'message']);
  });
  it('reads the generic error envelope', () => {
    expect(errorCode(err('NOT_FOUND'))).toBe('NOT_FOUND');
    expect(errorCode({ nonce: 'x', status: 'SENT' })).toBeNull();
    expect(errorCode('text')).toBeNull();
  });
});

describe('outcomes after the first POST', () => {
  it('503 after a possible write is unconfirmed, keeps the snapshot and nonce, and is not Sent', () => {
    const s = sending();
    const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(503, err('UNAVAILABLE')) });
    expect(next.phase).toBe('unconfirmed');
    if (next.phase === 'unconfirmed') {
      expect(next.reason).toBe('unavailable');
      expect(next.snapshot).toEqual(s.snapshot);
    }
  });
  it('202 PENDING is never Sent', () => {
    const s = sending();
    const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(202, { nonce: s.snapshot.nonce, status: 'PENDING' }) });
    expect(next.phase).toBe('unconfirmed');
    if (next.phase === 'unconfirmed') expect(next.reason).toBe('pending');
  });
  it('transport loss keeps the original snapshot and nonce', () => {
    const s = sending('lost', 'me@x.io');
    const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: { kind: 'transport' } });
    expect(next.phase).toBe('unconfirmed');
    if (next.phase === 'unconfirmed') {
      expect(next.reason).toBe('transport');
      expect(next.snapshot).toEqual({ nonce: s.snapshot.nonce, message: 'lost', email: 'me@x.io' });
    }
  });
  it('200 with a wrong or missing nonce, or a non-SENT body, is unconfirmed', () => {
    const s = sending();
    for (const body of [{ nonce: 'other', status: 'SENT' }, { status: 'SENT' }, { nonce: s.snapshot.nonce, status: 'PENDING' }, 'garbage', undefined]) {
      const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(200, body) });
      expect(next.phase).toBe('unconfirmed');
      if (next.phase === 'unconfirmed') expect(next.snapshot).toEqual(s.snapshot);
    }
  });
  it('only a closed 200 SENT with the same nonce is Sent; the echo may be lowercased', () => {
    const s = sending();
    const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(200, { nonce: s.snapshot.nonce, status: 'SENT' }) });
    expect(next).toEqual({ phase: 'sent', nonce: s.snapshot.nonce });
    const upper = sending();
    const mixed = reduce(upper, { type: 'submitted', nonce: upper.snapshot.nonce, result: http(200, { nonce: upper.snapshot.nonce.toUpperCase(), status: 'SENT' }) });
    expect(mixed.phase).toBe('sent');
  });
  it('ignores a response for a different nonce', () => {
    const s = sending();
    expect(reduce(s, { type: 'submitted', nonce: 'stale', result: http(200, { nonce: 'stale', status: 'SENT' }) })).toBe(s);
  });
  it('422 REJECTED returns editable text with a new nonce and no automatic resend', () => {
    const s = sending('rejected text', 'r@x.io');
    const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(422, { nonce: s.snapshot.nonce, status: 'REJECTED' }) });
    expect(next.phase).toBe('editing');
    if (next.phase === 'editing') {
      expect(next.draft).toEqual({ message: 'rejected text', email: 'r@x.io' });
      expect(next.nonce).not.toBe(s.snapshot.nonce);
      expect(next.notice).toMatch(/No issue was created/);
      const resend = reduce(next, { type: 'submit' });
      expect(resend.phase).toBe('sending');
      if (resend.phase === 'sending') expect(resend.snapshot.nonce).toBe(next.nonce);
    }
  });
  it('409 conflict is unconfirmed on the same nonce', () => {
    const s = sending();
    const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(409, err('CONFLICT')) });
    expect(next.phase).toBe('unconfirmed');
    if (next.phase === 'unconfirmed') expect(next.reason).toBe('conflict');
  });
  it('400 INVALID_INPUT on a first send is editable with the same nonce; any other 400 is unconfirmed', () => {
    const s = sending();
    const known = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(400, err('INVALID_INPUT')) });
    expect(known.phase).toBe('editing');
    if (known.phase === 'editing') expect(known.nonce).toBe(s.snapshot.nonce);
    for (const body of [undefined, 'bad', err('SOMETHING_ELSE')]) {
      const other = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(400, body) });
      expect(other.phase).toBe('unconfirmed');
      if (other.phase === 'unconfirmed') expect(other.snapshot).toEqual(s.snapshot);
    }
  });
  it('413 INVALID_INPUT on a first send is editable like 400; any other 413 is unconfirmed', () => {
    const big = 'x'.repeat(4000);
    const s = sending(big);
    const known = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(413, err('INVALID_INPUT')) });
    expect(known.phase).toBe('editing');
    if (known.phase === 'editing') {
      expect(known.nonce).toBe(s.snapshot.nonce);
      expect(known.draft.message).toBe(big);
    }
    const other = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(413, 'Payload Too Large') });
    expect(other.phase).toBe('unconfirmed');
  });
  it('429 THROTTLED respects Retry-After, blocks Send meanwhile and keeps the nonce; other 429 is unconfirmed', () => {
    const s = sending();
    const now = 1_000_000;
    const next = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(429, err('THROTTLED'), '30'), now });
    expect(next.phase).toBe('editing');
    if (next.phase === 'editing') {
      expect(next.nonce).toBe(s.snapshot.nonce);
      expect(next.throttledUntil).toBe(now + 30_000);
      expect(next.notice).toMatch(/30s/);
      expect(isThrottled(next, now + 1_000)).toBe(true);
      expect(isThrottled(next, now + 31_000)).toBe(false);
    }
    const other = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(429, undefined, '30'), now });
    expect(other.phase).toBe('unconfirmed');
  });
});

describe('while the outcome is unknown', () => {
  const unconfirmed = () => {
    const s = sending('frozen', 'f@x.io');
    return reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: { kind: 'transport' } });
  };
  it('does not let the original message or email change', () => {
    const u = unconfirmed();
    expect(reduce(u, { type: 'edit', field: 'message', value: 'changed' })).toBe(u);
    expect(reduce(u, { type: 'edit', field: 'email', value: 'x@y.z' })).toBe(u);
    expect(reduce(u, { type: 'submit' })).toBe(u);
  });
  it('Check uses the same nonce and a SENT status answer becomes Sent', () => {
    let u = unconfirmed();
    const original = snapshotOf(u).nonce;
    u = reduce(u, { type: 'check' });
    expect(u.phase === 'unconfirmed' && u.checking).toBe(true);
    const sent = reduce(u, { type: 'checked', nonce: original, result: http(200, { nonce: original, status: 'SENT' }) });
    expect(sent).toEqual({ phase: 'sent', nonce: original });
  });
  it('a checked result is ignored without a prior Check or for another nonce', () => {
    const u = unconfirmed();
    const original = snapshotOf(u).nonce;
    expect(reduce(u, { type: 'checked', nonce: original, result: http(200, { nonce: original, status: 'SENT' }) })).toBe(u);
    const checking = reduce(u, { type: 'check' });
    expect(reduce(checking, { type: 'checked', nonce: 'other', result: http(200, { nonce: 'other', status: 'SENT' }) })).toBe(checking);
  });
  it('NOT_FOUND as a closed body or as the generic 404 error offers an explicit Retry of the original nonce and body', () => {
    for (const body of [(n: string) => ({ nonce: n, status: 'NOT_FOUND' }), () => err('NOT_FOUND')]) {
      let u = unconfirmed();
      const snapshot = snapshotOf(u);
      u = reduce(u, { type: 'check' });
      u = reduce(u, { type: 'checked', nonce: snapshot.nonce, result: http(404, body(snapshot.nonce)) });
      expect(u.phase).toBe('unconfirmed');
      if (u.phase === 'unconfirmed') {
        expect(u.reason).toBe('not-found');
        expect(u.checking).toBe(false);
        expect(u.snapshot).toEqual(snapshot);
      }
      const retried = reduce(u, { type: 'retry' });
      expect(retried.phase).toBe('sending');
      if (retried.phase === 'sending') {
        expect(retried.snapshot).toEqual(snapshot);
        expect(retried.recovery).toBe(true);
      }
    }
  });
  it('a 404 without the NOT_FOUND code is unknown, not a Retry offer', () => {
    let u = reduce(unconfirmed(), { type: 'check' });
    const original = snapshotOf(u).nonce;
    u = reduce(u, { type: 'checked', nonce: original, result: http(404, err('OTHER')) });
    expect(u.phase === 'unconfirmed' && u.reason).toBe('unknown');
    expect(reduce(u, { type: 'retry' })).toBe(u);
  });
  it('Retry is only available after NOT_FOUND', () => {
    const u = unconfirmed();
    expect(reduce(u, { type: 'retry' })).toBe(u);
  });
  it('a failed or throttled check stays unconfirmed with the snapshot intact', () => {
    let u = unconfirmed();
    const original = snapshotOf(u);
    for (const result of [{ kind: 'transport' } as const, http(503, err('UNAVAILABLE')), http(500), http(200, { nonce: 'x', status: 'SENT' })]) {
      const checked = reduce(reduce(u, { type: 'check' }), { type: 'checked', nonce: original.nonce, result });
      expect(checked.phase).toBe('unconfirmed');
      if (checked.phase === 'unconfirmed') {
        expect(checked.snapshot).toEqual(original);
        expect(checked.checking).toBe(false);
      }
    }
    const now = 5_000;
    u = reduce(reduce(u, { type: 'check' }), { type: 'checked', nonce: original.nonce, result: http(429, err('THROTTLED'), '10'), now });
    expect(isThrottled(u, now + 1)).toBe(true);
    expect(reduce(u, { type: 'check', now: now + 1 })).toBe(u);
    expect(reduce(u, { type: 'check', now: now + 11_000 })).not.toBe(u);
  });
  it('REJECTED from the status check also returns editable text with a new nonce', () => {
    const u = reduce(unconfirmed(), { type: 'check' });
    const original = snapshotOf(u).nonce;
    const next = reduce(u, { type: 'checked', nonce: original, result: http(422, { nonce: original, status: 'REJECTED' }) });
    expect(next.phase).toBe('editing');
    if (next.phase === 'editing') {
      expect(next.draft.message).toBe('frozen');
      expect(next.nonce).not.toBe(original);
    }
  });
});

describe('recovery race: 404 -> Retry -> early refusal', () => {
  /** Status says NOT_FOUND while the original POST is still in flight; Retry can then be refused early. */
  const notFound = () => {
    const s = sending('racing', 'r@x.io');
    let u = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: { kind: 'transport' } });
    u = reduce(u, { type: 'check' });
    return reduce(u, { type: 'checked', nonce: s.snapshot.nonce, result: http(404, err('NOT_FOUND')) });
  };
  for (const [label, result] of [
    ['429 THROTTLED', http(429, err('THROTTLED'), '20')],
    ['400 INVALID_INPUT', http(400, err('INVALID_INPUT'))],
    ['413 INVALID_INPUT', http(413, err('INVALID_INPUT'))],
    ['unexpected body', http(400, undefined)],
    ['500', http(500)],
  ] as const) {
    it(`${label} after Retry keeps the immutable original snapshot; edits are ignored; Check uses the original nonce`, () => {
      const now = 10_000;
      let u = notFound();
      const original = snapshotOf(u);
      const retried = reduce(u, { type: 'retry' });
      expect(retried.phase).toBe('sending');
      u = reduce(retried, { type: 'submitted', nonce: original.nonce, result, now });
      expect(u.phase).toBe('unconfirmed');
      if (u.phase === 'unconfirmed') expect(u.snapshot).toEqual(original);
      expect(reduce(u, { type: 'edit', field: 'message', value: 'new draft' })).toBe(u);
      expect(reduce(u, { type: 'submit' })).toBe(u);
      const checking = reduce(u, { type: 'check', now: now + 1_000 });
      if (label === '429 THROTTLED') {
        // Throttle applies to Retry and Check alike; no new nonce, no automatic repost.
        expect(checking).toBe(u);
        expect(reduce(u, { type: 'retry', now: now + 1_000 })).toBe(u);
        expect(isThrottled(u, now + 19_000)).toBe(true);
        expect(isThrottled(u, now + 21_000)).toBe(false);
        return;
      }
      expect(checking.phase === 'unconfirmed' && checking.checking).toBe(true);
      const sent = reduce(checking, { type: 'checked', nonce: original.nonce, result: http(200, { nonce: original.nonce, status: 'SENT' }) });
      expect(sent).toEqual({ phase: 'sent', nonce: original.nonce });
    });
  }
  it('after the throttle passes, Retry still uses the original nonce and body', () => {
    let u = notFound();
    const original = snapshotOf(u);
    u = reduce(reduce(u, { type: 'retry' }), { type: 'submitted', nonce: original.nonce, result: http(429, err('THROTTLED'), '0'), now: 0 });
    expect(u.phase === 'unconfirmed' && u.reason).toBe('not-found');
    const again = reduce(u, { type: 'retry' });
    expect(again.phase).toBe('sending');
    if (again.phase === 'sending') expect(again.snapshot).toEqual(original);
  });
  it('a terminal REJECTED after Retry is the only path back to editing, with a new nonce', () => {
    const u = notFound();
    const original = snapshotOf(u);
    const next = reduce(reduce(u, { type: 'retry' }), { type: 'submitted', nonce: original.nonce, result: http(422, { nonce: original.nonce, status: 'REJECTED' }) });
    expect(next.phase).toBe('editing');
    if (next.phase === 'editing') expect(next.nonce).not.toBe(original.nonce);
  });
});

describe('draft lifetime', () => {
  it('a draft survives close and reopen because state is independent of the dialog', () => {
    let state = createFeedbackState(nonce);
    state = reduce(state, { type: 'edit', field: 'message', value: 'half written' });
    // Closing the dialog dispatches nothing; the same state object is rendered again on reopen.
    const reopened = state;
    expect(reopened.phase === 'editing' && reopened.draft.message).toBe('half written');
  });
  it('the draft is cleared only on a confirmed success', () => {
    const s = sending('done', 'd@x.io');
    const sent = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(200, { nonce: s.snapshot.nonce, status: 'SENT' }) });
    const fresh = reduce(sent, { type: 'acknowledge' });
    expect(fresh.phase).toBe('editing');
    if (fresh.phase === 'editing') {
      expect(fresh.draft).toEqual({ message: '', email: '' });
      expect(fresh.nonce).not.toBe(s.snapshot.nonce);
    }
    const stillUnconfirmed = reduce(s, { type: 'submitted', nonce: s.snapshot.nonce, result: http(503, err('UNAVAILABLE')) });
    expect(reduce(stillUnconfirmed, { type: 'acknowledge' })).toBe(stillUnconfirmed);
  });
});
