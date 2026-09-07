import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, defaultAdapters } from '../src/app.js';
import { emptyDatabase } from '../src/models.js';
import { createFileBackedApp, persistDatabase } from '../src/persist.js';
import {
  FeedbackNotSent,
  FEEDBACK_TOPIC,
  type FeedbackAdapter,
  type FeedbackInput,
  type FeedbackRecord,
} from '../src/feedback.js';
import { feedbackAdapterFromEnv } from '../src/feedback-adapter.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';

const context = { clientAddress: 'synthetic-address' };
const message = (): FeedbackInput => ({
  nonce: randomUUID(),
  message: ' exact\r\nfeedback ',
  email: 'reply@example.invalid',
});
function setup(adapter?: FeedbackAdapter) {
  const create = vi.fn(async () => ({ id: '123', number: 7 }));
  const find = vi.fn(async () => null);
  const app = new MultiplayerApp(emptyDatabase(), {
    ...defaultAdapters(),
    feedback: adapter ?? { binding: 'synthetic:target', create, find },
  });
  return { app, create, find };
}
afterEach(() => vi.restoreAllMocks());
describe('feedback file contract', () => {
  it('shares six reconciliation checks per minute across receipts and a durable file reload', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'feedback-budget-'));
    try {
      const file = path.join(dir, 'app.json');
      await persistDatabase(emptyDatabase(), file);
      const app = await createFileBackedApp(file);
      const create = vi.fn(async () => {
        throw new Error('ambiguous');
      });
      const find = vi.fn(async () => null);
      app.adapters.feedback = { binding: 'synthetic:target', create, find };
      const inputs = Array.from({ length: 8 }, message);
      for (const [index, value] of inputs.entries())
        await app.submitFeedback(value, { clientAddress: `addr-${index}` });
      const start = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(start + 60_001);
      const results = await Promise.all(inputs.map((value) => app.getFeedbackStatus(value.nonce)));
      expect(results.every((value) => value.status === 'PENDING')).toBe(true);
      expect(find).toHaveBeenCalledTimes(6);
      expect(create).toHaveBeenCalledTimes(8);
      const fresh = await createFileBackedApp(file);
      fresh.adapters.feedback = app.adapters.feedback;
      await Promise.all(inputs.map((value) => fresh.getFeedbackStatus(value.nonce)));
      expect(find).toHaveBeenCalledTimes(6); // Process reload cannot reset shared budget.
      // The operational budget row is not a ninth feedback submission.
      for (let index = 8; index < 30; index++)
        await fresh.submitFeedback(message(), { clientAddress: `addr-${index}` });
      expect(fresh.db.outbox.filter((row) => row.type === FEEDBACK_TOPIC)).toHaveLength(30);
      expect(create).toHaveBeenCalledTimes(30);
      clock.mockReturnValue(start + 120_002);
      await Promise.all(inputs.map((value) => fresh.getFeedbackStatus(value.nonce)));
      expect(find).toHaveBeenCalledTimes(12);
      expect(create).toHaveBeenCalledTimes(30);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('does not call reconciliation or consume its budget when atomic file persistence fails', async () => {
    const { app, find } = setup();
    const input = message();
    app.adapters.feedback!.create = async () => {
      throw new Error('ambiguous');
    };
    await app.submitFeedback(input, context);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_001);
    const before = structuredClone(app.db.outbox);
    registerTaskPublicationPersistence(app, async () => {
      throw new Error('disk failure');
    });
    await expect(app.getFeedbackStatus(input.nonce)).rejects.toThrow('disk failure');
    expect(app.db.outbox).toEqual(before);
    expect(find).not.toHaveBeenCalled();
  });

  it('confirms only persisted exact input and exposes no private issue/contact details', async () => {
    const { app, create } = setup();
    const input = message();
    expect(await app.submitFeedback(input, context)).toEqual({
      nonce: input.nonce,
      status: 'SENT',
    });
    expect(create).toHaveBeenCalledWith(input);
    expect(await app.getFeedbackStatus(input.nonce)).toEqual({
      nonce: input.nonce,
      status: 'SENT',
    });
    const row = app.db.outbox[0]!.payload as FeedbackRecord;
    expect(row.input).toEqual(input);
    expect(row.addressBucket).not.toContain(context.clientAddress);
  });
  it('serializes simultaneous same-nonce writes and retains lost-browser-response recovery', async () => {
    const { app, create } = setup();
    const input = message();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => app.submitFeedback(input, context)),
    );
    expect(results.every((result) => ['SENT', 'PENDING'].includes(result.status))).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
    expect(app.db.outbox).toHaveLength(1);
    expect(await app.submitFeedback(input, context)).toEqual({
      nonce: input.nonce,
      status: 'SENT',
    });
    await expect(app.submitFeedback({ ...input, message: 'other' }, context)).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
    expect(create).toHaveBeenCalledTimes(1);
  });
  it('rejects closed-shape, invalid nonce/email/message atomically', async () => {
    const { app, create } = setup();
    for (const input of [
      { ...message(), owner: 'attacker' },
      { ...message(), nonce: 'bad' },
      { ...message(), message: ' ' },
      { ...message(), message: 'x'.repeat(4001) },
      { ...message(), message: 'nul\0' },
      { ...message(), email: 'x\n@y.test' },
    ])
      await expect(app.submitFeedback(input, context)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    expect(create).not.toHaveBeenCalled();
    expect(app.db.outbox).toEqual([]);
  });
  it('enforces 3/address/10min and 30/hour with independent addresses', async () => {
    const { app, create } = setup();
    for (let i = 0; i < 3; i++) await app.submitFeedback(message(), context);
    await expect(app.submitFeedback(message(), context)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
    for (let i = 3; i < 30; i++)
      await app.submitFeedback(message(), { clientAddress: `address-${i}` });
    await expect(app.submitFeedback(message(), { clientAddress: 'new' })).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
    expect(create).toHaveBeenCalledTimes(30);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60_000 + 1);
    expect((await app.submitFeedback(message(), context)).status).toBe('SENT');
  });
  it('never repeats an ambiguous POST; status reconciliation is bounded by persisted clock', async () => {
    const create = vi.fn(async () => {
      throw new Error('provider may have written');
    });
    const find = vi.fn(async () => null as { id: string; number: number } | null);
    const { app } = setup({ binding: 'synthetic:target', create, find });
    const input = message();
    expect((await app.submitFeedback(input, context)).status).toBe('PENDING');
    await app.submitFeedback(input, context);
    await app.getFeedbackStatus(input.nonce);
    expect(create).toHaveBeenCalledTimes(1);
    expect(find).not.toHaveBeenCalled();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_001);
    await Promise.all(Array.from({ length: 5 }, () => app.getFeedbackStatus(input.nonce)));
    expect(find).toHaveBeenCalledTimes(1);
    find.mockResolvedValue({ id: '123', number: 7 });
    clock.mockReturnValue(Date.now() + 60_001);
    expect((await app.getFeedbackStatus(input.nonce)).status).toBe('SENT');
    expect(create).toHaveBeenCalledTimes(1);
  });
  it('retains failed durable confirmation as pending and heals only by a positive provider read', async () => {
    const { app, create, find } = setup();
    const input = message();
    let writes = 0;
    registerTaskPublicationPersistence(app, async (_snapshot, commit) => {
      writes++;
      if (writes === 2) throw new Error('disk failure');
      commit();
    });
    await expect(app.submitFeedback(input, context)).rejects.toThrow('disk failure');
    expect((await app.submitFeedback(input, context)).status).toBe('PENDING');
    expect(create).toHaveBeenCalledTimes(1);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_001);
    find.mockResolvedValueOnce({ id: '123', number: 7 } as never);
    expect((await app.getFeedbackStatus(input.nonce)).status).toBe('SENT');
  });
  it('never dispatches before admission persistence and preserves rejected state', async () => {
    const { app, create } = setup();
    registerTaskPublicationPersistence(app, async () => {
      throw new Error('disk failure');
    });
    await expect(app.submitFeedback(message(), context)).rejects.toThrow('disk failure');
    expect(create).not.toHaveBeenCalled();
    expect(app.db.outbox).toEqual([]);
    const rejected = setup({
      binding: 'synthetic:target',
      create: async () => {
        throw new FeedbackNotSent();
      },
      find: async () => null,
    });
    const input = message();
    expect((await rejected.app.submitFeedback(input, context)).status).toBe('REJECTED');
    expect((await rejected.app.submitFeedback(input, context)).status).toBe('REJECTED');
  });
  it('survives native file reload without a second POST or synthetic success', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'feedback-file-'));
    try {
      const file = path.join(dir, 'app.json');
      await persistDatabase(emptyDatabase(), file);
      const app = await createFileBackedApp(file);
      const input = message();
      const create = vi.fn(async () => {
        throw new Error('lost');
      });
      app.adapters.feedback = { binding: 'synthetic:target', create, find: async () => null };
      expect((await app.submitFeedback(input, context)).status).toBe('PENDING');
      const fresh = await createFileBackedApp(file);
      fresh.adapters.feedback = app.adapters.feedback;
      expect((await fresh.submitFeedback(input, context)).status).toBe('PENDING');
      expect(fresh.db.outbox.filter((row) => row.type === FEEDBACK_TOPIC)).toHaveLength(1);
      expect(create).toHaveBeenCalledTimes(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('fails closed for missing target/binding and unknown receipt; no visitor OAuth settings required', async () => {
    expect(feedbackAdapterFromEnv({})).toBeUndefined();
    expect(new MultiplayerApp(emptyDatabase()).feedbackAvailable()).toBe(false);
    expect(() => feedbackAdapterFromEnv({ FEEDBACK_MODE: 'live' })).toThrow('GITHUB_APP_ID');
    const { app } = setup();
    expect(app.feedbackAvailable()).toBe(true);
    const input = message();
    await app.submitFeedback(input, context);
    app.adapters.feedback = {
      binding: 'changed',
      create: async () => ({ id: '1', number: 1 }),
      find: async () => null,
    };
    await expect(app.submitFeedback(input, context)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await expect(app.getFeedbackStatus(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    delete app.adapters.feedback;
    await expect(app.submitFeedback(message(), context)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
  });
});
