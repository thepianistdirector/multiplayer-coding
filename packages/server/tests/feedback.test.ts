import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAdapters } from '../src/app.js';
import {
  FeedbackNotSent,
  FEEDBACK_TOPIC,
  type FeedbackAdapter,
  type FeedbackInput,
  type FeedbackRecord,
} from '../src/feedback.js';
import { feedbackAdapterFromEnv } from '../src/feedback-adapter.js';
import { createTestApp, testQuery } from './helpers/test-app.js';

// Concurrency, reconciliation budget and restarts are covered in pg/feedback.pg.test.ts.
const context = { clientAddress: 'synthetic-address' };
const message = (): FeedbackInput => ({
  nonce: randomUUID(),
  message: ' exact\r\nfeedback ',
  email: 'reply@example.invalid',
});
async function setup(adapter?: FeedbackAdapter) {
  const create = vi.fn(async () => ({ id: '123', number: 7 }));
  const find = vi.fn(async () => null);
  const app = await createTestApp({
    adapters: { ...defaultAdapters(), feedback: adapter ?? { binding: 'synthetic:target', create, find } },
  });
  return { app, create, find };
}
const saved = () =>
  testQuery<{ payload: FeedbackRecord }>('SELECT payload FROM outbox WHERE type = $1', [FEEDBACK_TOPIC]);

afterEach(() => vi.restoreAllMocks());

describe('feedback', () => {
  it('confirms only persisted exact input and exposes no private issue/contact details', async () => {
    const { app, create } = await setup();
    const input = message();
    const receipt = { nonce: input.nonce, status: 'SENT' };

    expect(await app.submitFeedback(input, context)).toEqual(receipt);
    expect(create).toHaveBeenCalledWith(input);
    expect(await app.getFeedbackStatus(input.nonce)).toEqual(receipt);
    const [row] = await saved();
    expect(row!.payload.input).toEqual(input);
    expect(row!.payload.addressBucket).not.toContain(context.clientAddress);
  });

  it('rejects closed-shape, invalid nonce/email/message atomically', async () => {
    const { app, create } = await setup();
    for (const input of [
      { ...message(), owner: 'attacker' },
      { ...message(), nonce: 'bad' },
      { ...message(), message: ' ' },
      { ...message(), message: 'x'.repeat(4001) },
      { ...message(), message: 'nul\0' },
      { ...message(), email: 'x\n@y.test' },
    ]) {
      await expect(app.submitFeedback(input, context)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    expect(create).not.toHaveBeenCalled();
    expect(await saved()).toEqual([]);
  });

  it('enforces 3 per address in 10 minutes and 30 per hour, then admits again', async () => {
    const { app, create } = await setup();
    const quota = { code: 'QUOTA_EXCEEDED' };
    for (let i = 0; i < 3; i++) await app.submitFeedback(message(), context);
    await expect(app.submitFeedback(message(), context)).rejects.toMatchObject(quota);
    for (let i = 3; i < 30; i++) await app.submitFeedback(message(), { clientAddress: `address-${i}` });
    await expect(app.submitFeedback(message(), { clientAddress: 'new' })).rejects.toMatchObject(quota);
    expect(create).toHaveBeenCalledTimes(30);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60_000 + 1);
    expect((await app.submitFeedback(message(), context)).status).toBe('SENT');
  });

  it('never repeats an ambiguous POST; a later positive read confirms it', async () => {
    const create = vi.fn(async () => {
      throw new Error('provider may have written');
    });
    const find = vi.fn(async () => null as { id: string; number: number } | null);
    const { app } = await setup({ binding: 'synthetic:target', create, find });
    const input = message();

    expect((await app.submitFeedback(input, context)).status).toBe('PENDING');
    await app.submitFeedback(input, context);
    await app.getFeedbackStatus(input.nonce);
    expect(create).toHaveBeenCalledTimes(1);
    expect(find).not.toHaveBeenCalled();

    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start + 60_001);
    await Promise.all(Array.from({ length: 5 }, () => app.getFeedbackStatus(input.nonce)));
    expect(find).toHaveBeenCalledTimes(1);
    find.mockResolvedValue({ id: '123', number: 7 });
    clock.mockReturnValue(start + 120_002);
    expect((await app.getFeedbackStatus(input.nonce)).status).toBe('SENT');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps a definite provider rejection rejected', async () => {
    const create = vi.fn(async () => {
      throw new FeedbackNotSent();
    });
    const { app } = await setup({ binding: 'synthetic:target', create, find: async () => null });
    const input = message();

    expect((await app.submitFeedback(input, context)).status).toBe('REJECTED');
    expect((await app.submitFeedback(input, context)).status).toBe('REJECTED');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('fails closed for a missing or changed target and for an unknown receipt', async () => {
    expect(feedbackAdapterFromEnv({})).toBeUndefined();
    expect(() => feedbackAdapterFromEnv({ FEEDBACK_MODE: 'live' })).toThrow('GITHUB_APP_ID');
    expect((await createTestApp()).feedbackAvailable()).toBe(false);

    const { app } = await setup();
    expect(app.feedbackAvailable()).toBe(true);
    const input = message();
    await app.submitFeedback(input, context);
    app.adapters.feedback = {
      binding: 'changed',
      create: async () => ({ id: '1', number: 1 }),
      find: async () => null,
    };
    await expect(app.submitFeedback(input, context)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.getFeedbackStatus(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    delete app.adapters.feedback;
    await expect(app.submitFeedback(message(), context)).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });
});
