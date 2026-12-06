import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { handleFeedback, type FeedbackHttpApp } from '../lib/feedback-handlers';
import { resetRateLimitForTests } from '../lib/rate-limit';
const nonce = '71f6a634-54a1-4a47-ae5d-6c09f15cba3f';
const origin = 'https://tanduna.test';
function request(input: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/v1/feedback`, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(input) });
}
function setup(status: 'SENT' | 'PENDING' | 'REJECTED' | 'NOT_FOUND' = 'SENT') {
  const app = { submitFeedback: vi.fn().mockResolvedValue({ nonce, status }), getFeedbackStatus: vi.fn().mockResolvedValue({ nonce, status }) };
  const getApp = vi.fn(async () => app as FeedbackHttpApp);
  return { app, getApp };
}
beforeEach(() => { resetRateLimitForTests(); vi.stubEnv('TRUSTED_PROXY', 'false'); });
afterEach(() => vi.unstubAllEnvs());
describe('public feedback HTTP boundary', () => {
  it('rejects cross-origin, missing-origin and malformed bodies before opening the app', async () => {
    const { getApp } = setup();
    for (const originValue of ['https://other.test', '']) expect((await handleFeedback(request({ nonce, message: 'Hi' }, { origin: originValue }), getApp, 'submit')).status).toBe(403);
    for (const input of [null, [], { nonce, message: '' }, { nonce: 'guessable', message: 'Hi' }, { nonce, message: 'Hi', clientAddress: 'forged' }, { nonce, message: 'Hi', repository: 'other/private' }]) {
      expect((await handleFeedback(request(input), getApp, 'submit')).status).toBe(400);
    }
    expect(getApp).not.toHaveBeenCalled();
  });
  it('enforces actual streamed bytes even when content-length lies', async () => {
    const { getApp } = setup();
    const req = new Request(`${origin}/api/v1/feedback`, { method: 'POST', headers: { origin, 'content-type': 'application/json', 'content-length': '1' }, body: new Uint8Array(32 * 1024 + 1) });
    expect((await handleFeedback(req, getApp, 'submit')).status).toBe(413);
    expect(getApp).not.toHaveBeenCalled();
  });
  it('preserves authored text and optional explicit email without exporting request metadata', async () => {
    const { app, getApp } = setup();
    const input = { nonce, message: '  My report\nwith details  ', email: 'reader@example.test' };
    const result = await handleFeedback(request(input, { cookie: 'secret', authorization: 'secret', 'x-forwarded-for': 'forged' }), getApp, 'submit');
    expect(app.submitFeedback).toHaveBeenCalledWith(input, { clientAddress: 'direct' });
    expect(await result.json()).toEqual({ nonce, status: 'SENT' });
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(result.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it('does not invent an email when omitted', async () => {
    const { app, getApp } = setup();
    await handleFeedback(request({ nonce, message: 'Hi' }), getApp, 'submit');
    expect(app.submitFeedback).toHaveBeenCalledWith({ nonce, message: 'Hi' }, { clientAddress: 'direct' });
  });
  it('uses only the opted-in trusted proxy address', async () => {
    vi.stubEnv('TRUSTED_PROXY', 'true');
    const { app, getApp } = setup();
    await handleFeedback(request({ nonce, message: 'Hi' }, { 'x-forwarded-for': '192.0.2.3, 192.0.2.4' }), getApp, 'submit');
    expect(app.submitFeedback).toHaveBeenCalledWith({ nonce, message: 'Hi' }, { clientAddress: '192.0.2.3' });
  });
  it.each([['SENT', 200], ['PENDING', 202], ['REJECTED', 422], ['NOT_FOUND', 404]] as const)('returns truthful %s without exposing private issue fields', async (status, expectedCode) => {
    const { app, getApp } = setup(status);
    app.getFeedbackStatus.mockResolvedValue({ nonce, status, issueUrl: 'https://github.test/private/1', body: 'private' });
    const response = await handleFeedback(request({ nonce }), getApp, 'status');
    expect(response.status).toBe(expectedCode);
    expect(await response.json()).toEqual({ nonce, status });
    expect(app.submitFeedback).not.toHaveBeenCalled();
  });
  it('never reports provider exceptions or mismatched receipts as success', async () => {
    const { app, getApp } = setup();
    app.submitFeedback.mockRejectedValueOnce(new Error('Authorization: secret')).mockResolvedValueOnce({ nonce: 'different', status: 'SENT' });
    for (let i = 0; i < 2; i++) {
      const response = await handleFeedback(request({ nonce, message: 'Hi' }), getApp, 'submit');
      expect(response.status).toBe(503);
      expect(JSON.stringify(await response.json())).not.toContain('secret');
    }
  });
  it('keeps domain conflict and throttle outcomes distinct from sent', async () => {
    const { app, getApp } = setup();
    app.submitFeedback.mockRejectedValueOnce(new DomainError('CONFLICT', 'private input')).mockRejectedValueOnce(new DomainError('QUOTA_EXCEEDED', 'internal bucket'));
    expect((await handleFeedback(request({ nonce, message: 'Hi' }), getApp, 'submit')).status).toBe(409);
    expect((await handleFeedback(request({ nonce, message: 'Hi' }), getApp, 'submit')).status).toBe(429);
  });
  it('limits early status work without trusting rotated untrusted addresses', async () => {
    const { app, getApp } = setup();
    for (let i = 0; i < 30; i++) expect((await handleFeedback(request({ nonce }, { 'x-forwarded-for': String(i) }), getApp, 'status')).status).toBe(200);
    const last = await handleFeedback(request({ nonce }, { 'x-forwarded-for': 'new' }), getApp, 'status');
    expect(last.status).toBe(429);
    expect(last.headers.get('retry-after')).toBeTruthy();
    expect(app.getFeedbackStatus).toHaveBeenCalledTimes(30);
  });
  it('rejects extra status fields so polling cannot mutate submitted content', async () => {
    const { getApp } = setup();
    expect((await handleFeedback(request({ nonce, message: 'changed' }), getApp, 'status')).status).toBe(400);
    expect(getApp).not.toHaveBeenCalled();
  });
});

it('maps missing receipt exceptions to a private404 and projects only bounded retry timing', async () => {
  const { app, getApp } = setup();
  app.getFeedbackStatus.mockRejectedValueOnce(new DomainError('NOT_FOUND', 'private receipt details'));
  const missing = await handleFeedback(request({ nonce }), getApp, 'status');
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Submission not found.' } });
  for (const [delay, expected] of [[73, '73'], [1.1, '2'], [99999, '3600'], [NaN, null], [-1, null], ['secret', null]] as const) {
    app.submitFeedback.mockRejectedValueOnce(new DomainError('QUOTA_EXCEEDED', 'internal admission', { retryAfterSeconds: delay }));
    const throttled = await handleFeedback(request({ nonce, message: 'Hi' }), getApp, 'submit');
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get('retry-after')).toBe(expected);
    expect(await throttled.json()).toEqual({ error: { code: 'THROTTLED', message: 'Please wait before trying again.' } });
  }
});

it('normalizes accepted UUID spelling before submission and recovery', async () => {
  const { app, getApp } = setup();
  const submit = await handleFeedback(request({ nonce: nonce.toUpperCase(), message: 'Hi' }), getApp, 'submit');
  expect(submit.status).toBe(200);
  expect(app.submitFeedback).toHaveBeenCalledWith({ nonce, message: 'Hi' }, { clientAddress: 'direct' });
  expect(await submit.json()).toEqual({ nonce, status: 'SENT' });
  const status = await handleFeedback(request({ nonce: nonce.toUpperCase() }), getApp, 'status');
  expect(status.status).toBe(200);
  expect(app.getFeedbackStatus).toHaveBeenCalledWith(nonce);
});

it('accepts the full valid message bound even when JSON escaping expands its wire bytes', async () => {
  const { app, getApp } = setup();
  const message = '\u0001'.repeat(4000);
  expect(new TextEncoder().encode(JSON.stringify({ nonce, message })).length).toBeGreaterThan(16 * 1024);
  const response = await handleFeedback(request({ nonce, message }), getApp, 'submit');
  expect(response.status).toBe(200);
  expect(app.submitFeedback).toHaveBeenCalledWith({ nonce, message }, { clientAddress: 'direct' });
});
