import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST_TIMEOUT_MS, postJson } from '../components/tanduna/feedbackTransport';
import { createFeedbackState, reduceFeedback, type FeedbackState } from '../components/tanduna/feedbackState';

type FetchImpl = typeof globalThis.fetch;

function fakeResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return { status, headers: new Headers(headers), json: () => Promise.resolve(body) } as unknown as Response;
}

let counter = 0;
const nonce = () => `n-${++counter}`;
const reduce = (s: FeedbackState, e: Parameters<typeof reduceFeedback>[1]) => reduceFeedback(s, e, nonce);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('postJson deadline', () => {
  it('returns the parsed response and Retry-After when the server answers in time', async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () => fakeResponse(429, { error: { code: 'THROTTLED' } }, { 'retry-after': '7' }));
    const result = await postJson('/api/v1/feedback', { nonce: 'a', message: 'm' }, { fetch: fetchImpl });
    expect(result).toEqual({ kind: 'http', status: 429, body: { error: { code: 'THROTTLED' } }, retryAfter: '7' });
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(JSON.parse(String(init?.body))).toEqual({ nonce: 'a', message: 'm' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('a held fetch is aborted and reported as transport after 20 seconds, with exactly one request', async () => {
    let signal: AbortSignal | undefined;
    const fetchImpl = vi.fn<FetchImpl>((_, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {}); // never settles
    });
    const pending = postJson('/api/v1/feedback', {}, { fetch: fetchImpl });
    await vi.advanceTimersByTimeAsync(POST_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    await expect(pending).resolves.toEqual({ kind: 'transport' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('a held response body is also bounded by the same deadline', async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () => ({ status: 200, headers: new Headers(), json: () => new Promise(() => {}) }) as unknown as Response);
    const pending = postJson('/api/v1/feedback/status', { nonce: 'a' }, { fetch: fetchImpl });
    await vi.advanceTimersByTimeAsync(POST_TIMEOUT_MS);
    await expect(pending).resolves.toEqual({ kind: 'transport' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('a transport that ignores abort and settles late is still bounded and causes no unhandled rejection', async () => {
    let settleLate: (value: Response) => void = () => {};
    let rejectLate: (reason: unknown) => void = () => {};
    const fetchImpl = vi.fn<FetchImpl>(() => new Promise<Response>((resolve, reject) => { settleLate = resolve; rejectLate = reject; }));
    const first = postJson('/api/v1/feedback', {}, { fetch: fetchImpl, timeoutMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(first).resolves.toEqual({ kind: 'transport' });
    settleLate(fakeResponse(200, { nonce: 'a', status: 'SENT' }));
    await vi.advanceTimersByTimeAsync(0);
    const second = postJson('/api/v1/feedback', {}, { fetch: fetchImpl, timeoutMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(second).resolves.toEqual({ kind: 'transport' });
    rejectLate(new Error('late failure'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('a throwing fetch or unparsable body never rejects', async () => {
    await expect(postJson('/x', {}, { fetch: () => Promise.reject(new TypeError('offline')) })).resolves.toEqual({ kind: 'transport' });
    const bad = { status: 503, headers: new Headers(), json: () => Promise.reject(new SyntaxError('html')) } as unknown as Response;
    await expect(postJson('/x', {}, { fetch: async () => bad })).resolves.toEqual({ kind: 'http', status: 503, body: undefined, retryAfter: null });
  });
});

describe('deadline outcome through the reducer', () => {
  it('after a timed-out send the submission is checkable, ends PENDING, and the late answer cannot mark a new draft Sent', () => {
    let s = createFeedbackState(nonce);
    s = reduce(s, { type: 'edit', field: 'message', value: 'slow' });
    s = reduce(s, { type: 'submit' });
    const original = s.phase === 'sending' ? s.snapshot : null;
    // What postJson resolves to after 20 s.
    s = reduce(s, { type: 'submitted', nonce: original!.nonce, result: { kind: 'transport' } });
    expect(s.phase).toBe('unconfirmed');
    if (s.phase === 'unconfirmed') {
      expect(s.reason).toBe('transport');
      expect(s.checking).toBe(false);
      expect(s.snapshot).toEqual(original);
    }
    s = reduce(s, { type: 'check' });
    s = reduce(s, { type: 'checked', nonce: original!.nonce, result: { kind: 'http', status: 202, body: { nonce: original!.nonce, status: 'PENDING' } } });
    expect(s.phase === 'unconfirmed' && s.reason).toBe('pending');
    expect(s.phase === 'unconfirmed' && s.checking).toBe(false);
    // The late original response arrives now: state is not `sending`, so it is ignored.
    expect(reduce(s, { type: 'submitted', nonce: original!.nonce, result: { kind: 'http', status: 200, body: { nonce: original!.nonce, status: 'SENT' } } })).toBe(s);
    // A rejected check returns to editing with a new nonce; the late SENT for the old nonce cannot confirm the new draft.
    s = reduce(reduce(s, { type: 'check' }), { type: 'checked', nonce: original!.nonce, result: { kind: 'http', status: 422, body: { nonce: original!.nonce, status: 'REJECTED' } } });
    s = reduce(s, { type: 'submit' });
    expect(s.phase).toBe('sending');
    const late = reduce(s, { type: 'submitted', nonce: original!.nonce, result: { kind: 'http', status: 200, body: { nonce: original!.nonce, status: 'SENT' } } });
    expect(late).toBe(s);
  });

  it('a timed-out check keeps the snapshot and clears checking', () => {
    let s = createFeedbackState(nonce);
    s = reduce(s, { type: 'edit', field: 'message', value: 'slow' });
    s = reduce(s, { type: 'submit' });
    const original = s.phase === 'sending' ? s.snapshot : null;
    s = reduce(s, { type: 'submitted', nonce: original!.nonce, result: { kind: 'http', status: 503, body: undefined } });
    s = reduce(s, { type: 'check' });
    s = reduce(s, { type: 'checked', nonce: original!.nonce, result: { kind: 'transport' } });
    expect(s.phase).toBe('unconfirmed');
    if (s.phase === 'unconfirmed') {
      expect(s.checking).toBe(false);
      expect(s.snapshot).toEqual(original);
      expect(s.reason).toBe('unavailable');
    }
  });
});
