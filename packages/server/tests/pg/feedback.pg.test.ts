import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createFeedbackIssueClient, FEEDBACK_REPOSITORY } from '@multiplayer/github';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PgApp } from '../../src/pg/app.js';
import {
  FEEDBACK_TOPIC,
  FEEDBACK_CONTROL_TOPIC,
  FEEDBACK_CONTROL_ID,
  type FeedbackRecord,
} from '../../src/feedback.js';
import { drainOutbox, enqueueNotification, processOutboxJob } from '../../src/pg/outbox.js';
import { withService } from '../../src/pg/client.js';
import { openPgHarness, PG_ENABLED, resetHarness, insertUser, type PgHarness } from './harness.js';

const input = () => ({
  nonce: randomUUID(),
  message: 'Native private feedback',
  email: 'explicit@example.invalid',
});
describe.skipIf(!PG_ENABLED)('feedback PostgreSQL boundary', () => {
  let h: PgHarness;
  beforeAll(async () => {
    h = await openPgHarness();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetHarness(h);
    h.app.adapters.feedback = {
      binding: 'synthetic:fixed',
      create: async () => ({ id: '101', number: 1 }),
      find: async () => null,
    };
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await h?.close();
  });
  it('caps cross-instance reconciliation at six per minute across thirty pending receipts and isolates its control row', async () => {
    const create = vi.fn(async () => {
      throw new Error('ambiguous');
    });
    const calls: Array<{ method: string; url: string }> = [];
    const api = `https://api.github.com/repos/${FEEDBACK_REPOSITORY}`;
    const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ format: 'pem', type: 'pkcs8' })
      .toString();
    const client = createFeedbackIssueClient({
      appId: 1,
      privateKey,
      userAgent: 'synthetic-budget-test',
      installationId: 5,
      repositoryId: 42,
      botUserId: 7,
      transport: async (request) => {
        calls.push({ method: request.method, url: request.url });
        if (request.url.endsWith('/access_tokens'))
          return {
            status: 201,
            body: {
              token: 'synthetic',
              expires_at: '2099-01-01',
              repository_selection: 'selected',
              permissions: { issues: 'write' },
            },
          };
        if (request.url === api)
          return {
            status: 200,
            body: { id: 42, full_name: FEEDBACK_REPOSITORY, private: true, has_issues: true },
          };
        return {
          status: 200,
          body: Array.from({ length: 30 }, () => ({ body: 'Unrelated synthetic issue' })),
        };
      },
    });
    const find = vi.fn((value: Parameters<typeof client.find>[0]) => client.find(value));
    h.app.adapters.feedback = { binding: client.binding, create, find };
    const payloads = Array.from({ length: 30 }, input);
    for (const [index, value] of payloads.entries())
      await h.app.submitFeedback(value, { clientAddress: `budget-${index}` });
    const second = new PgApp({
      pool: h.app.pool,
      servicePool: h.app.servicePool,
      adapters: h.app.adapters,
    });
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start + 60_001);
    const round = () =>
      Promise.all(
        payloads.map((value, index) => (index % 2 ? second : h.app).getFeedbackStatus(value.nonce)),
      );
    expect((await round()).every((row) => row.status === 'PENDING')).toBe(true);
    expect(find).toHaveBeenCalledTimes(6);
    expect(calls).toHaveLength(30); // Six bounded five-request reconciliations, not150.
    expect(create).toHaveBeenCalledTimes(30);
    await round();
    expect(find).toHaveBeenCalledTimes(6);
    const control = (
      await h.owner.query('SELECT payload, processed_at FROM outbox WHERE id=$1 AND type=$2', [
        FEEDBACK_CONTROL_ID,
        FEEDBACK_CONTROL_TOPIC,
      ])
    ).rows[0];
    expect(control.payload).toHaveLength(6);
    expect(control.processed_at).toBeNull();
    expect((await drainOutbox(h.app.servicePool, processOutboxJob)).claimed).toBe(0);
    expect((await drainOutbox(h.app.servicePool, async () => {})).claimed).toBe(0);
    clock.mockReturnValue(start + 120_002);
    await round();
    expect(find).toHaveBeenCalledTimes(12);
    expect(calls).toHaveLength(60);
    expect(
      calls.filter((call) => call.method === 'POST' && call.url === api + '/issues'),
    ).toHaveLength(0);
    expect(create).toHaveBeenCalledTimes(30);
    const rows = await h.owner.query('SELECT payload FROM outbox WHERE type=$1', [FEEDBACK_TOPIC]);
    expect(rows.rows).toHaveLength(30);
    expect(rows.rows.every((row) => row.payload.status === 'PENDING')).toBe(true);
    expect(
      (await h.owner.query('SELECT payload FROM outbox WHERE id=$1', [FEEDBACK_CONTROL_ID])).rows[0]
        .payload,
    ).toHaveLength(6);
  });
  it('serializes native cross-instance concurrent nonce claims and input conflict', async () => {
    const create = vi.fn(async () => ({ id: '101', number: 1 }));
    h.app.adapters.feedback!.create = create;
    const second = new PgApp({
      pool: h.app.pool,
      servicePool: h.app.servicePool,
      adapters: h.app.adapters,
    });
    const payload = input();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        (index % 2 ? second : h.app).submitFeedback(payload, { clientAddress: 'same' }),
      ),
    );
    expect(results.every((row) => ['SENT', 'PENDING'].includes(row.status))).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
    expect((await second.submitFeedback(payload, { clientAddress: 'same' })).status).toBe('SENT');
    await expect(
      second.submitFeedback(
        { ...payload, email: 'different@example.invalid' },
        { clientAddress: 'same' },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (
        await h.owner.query('SELECT count(*)::int AS n FROM outbox WHERE type = $1', [
          FEEDBACK_TOPIC,
        ])
      ).rows[0].n,
    ).toBe(1);
  });
  it('enforces concurrent address and global admission without weakening unrelated roles', async () => {
    const same = await Promise.allSettled(
      Array.from({ length: 8 }, () => h.app.submitFeedback(input(), { clientAddress: 'same' })),
    );
    expect(same.filter((row) => row.status === 'fulfilled')).toHaveLength(3);
    expect(
      same
        .filter((row) => row.status === 'rejected')
        .every((row) => row.status === 'rejected' && row.reason.code === 'QUOTA_EXCEEDED'),
    ).toBe(true);
    for (let i = 0; i < 25; i++)
      await h.app.submitFeedback(input(), { clientAddress: `addr-${i}` });
    const global = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        h.app.submitFeedback(input(), { clientAddress: `new-${i}` }),
      ),
    );
    expect(global.filter((row) => row.status === 'fulfilled')).toHaveLength(2);
    expect(
      (
        await h.owner.query('SELECT count(*)::int AS n FROM outbox WHERE type = $1', [
          FEEDBACK_TOPIC,
        ])
      ).rows[0].n,
    ).toBe(30);
    for (const sql of [
      'SELECT * FROM outbox',
      "UPDATE outbox SET payload = '{}'::jsonb",
      'DELETE FROM outbox',
    ])
      await expect(h.app.pool.query(sql)).rejects.toMatchObject({ code: '42501' });
  });
  it('keeps uncertain state after a fresh instance and allows only one bounded reconciliation claim', async () => {
    const create = vi.fn(async () => {
      // Independent owner connection sees the committed claim before any provider side effect.
      const rows = await h.owner.query('SELECT payload, processed_at FROM outbox WHERE type = $1', [
        FEEDBACK_TOPIC,
      ]);
      expect(rows.rows).toHaveLength(1);
      expect(rows.rows[0].payload.status).toBe('PENDING');
      expect(rows.rows[0].processed_at).toBeNull();
      throw new Error('synthetic ambiguous network');
    });
    const find = vi.fn(async () => ({ id: '101', number: 1 }));
    h.app.adapters.feedback = { binding: 'synthetic:fixed', create, find };
    const payload = input();
    expect((await h.app.submitFeedback(payload, { clientAddress: 'one' })).status).toBe('PENDING');
    const fresh = new PgApp({
      pool: h.app.pool,
      servicePool: h.app.servicePool,
      adapters: h.app.adapters,
    });
    expect((await fresh.submitFeedback(payload, { clientAddress: 'one' })).status).toBe('PENDING');
    await h.owner.query(
      "UPDATE outbox SET payload = jsonb_set(payload, '{nextCheckAt}', '0') WHERE id = $1",
      [`feedback:${payload.nonce}`],
    );
    await Promise.all(Array.from({ length: 6 }, () => fresh.getFeedbackStatus(payload.nonce)));
    expect(create).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledTimes(1);
    expect(await fresh.getFeedbackStatus(payload.nonce)).toEqual({
      nonce: payload.nonce,
      status: 'SENT',
    });
  });
  it('notification and custom drains cannot consume pending feedback', async () => {
    h.app.adapters.feedback!.create = async () => {
      throw new Error('unknown');
    };
    const payload = input();
    await h.app.submitFeedback(payload, { clientAddress: 'one' });
    await insertUser(h.owner, {
      id: 'feedback-notified',
      username: 'feedback-notified',
      email: 'notify@example.invalid',
    });
    await withService(h.app.servicePool, 'feedback-test', (tx) =>
      enqueueNotification(tx, {
        userId: 'feedback-notified',
        title: 'Actual notification',
        body: 'Body',
      }),
    );
    expect((await drainOutbox(h.app.servicePool, processOutboxJob)).processed).toBe(1);
    expect((await drainOutbox(h.app.servicePool, async () => {})).claimed).toBe(0);
    const row = (
      await h.owner.query<{ payload: FeedbackRecord; processed_at: number | null }>(
        'SELECT payload, processed_at FROM outbox WHERE id = $1',
        [`feedback:${payload.nonce}`],
      )
    ).rows[0]!;
    expect(row.payload.status).toBe('PENDING');
    expect(row.processed_at).toBeNull();
    expect((await h.owner.query('SELECT count(*)::int AS n FROM notifications')).rows[0].n).toBe(1);
  });
  it('rejects unknown receipts, invalid input and changed target without exposing stored contact', async () => {
    const payload = input();
    await h.app.submitFeedback(payload, { clientAddress: 'one' });
    await expect(h.app.getFeedbackStatus(randomUUID())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      h.app.submitFeedback({ ...input(), pageUrl: '/private' } as ReturnType<typeof input>, {
        clientAddress: 'two',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    h.app.adapters.feedback!.binding = 'different';
    await expect(h.app.getFeedbackStatus(payload.nonce)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    expect(
      (
        await h.owner.query('SELECT count(*)::int AS n FROM outbox WHERE type = $1', [
          FEEDBACK_TOPIC,
        ])
      ).rows[0].n,
    ).toBe(1);
  });
});
