import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPgHarness, resetHarness, PG_ENABLED, type PgHarness } from './harness.js';
import {
  CONTACT_ADDRESS,
  CONTACT_RETRY_WINDOW_MS,
  createContactEmailService,
  type ContactEmailEvent,
  type ContactForward,
} from '../../src/contact-email.js';
import { createPgContactEmailStore } from '../../src/pg/contact-email.js';

let h: PgHarness;
let owner: PgHarness['owner'];
let service: PgHarness['app']['servicePool'];
let ordinary: PgHarness['app']['pool'];
let store: ReturnType<typeof createPgContactEmailStore>;
const event = (): ContactEmailEvent => ({
  eventId: 'msg_' + randomUUID().replaceAll('-', ''),
  emailId: randomUUID(),
});
const destination = 'owner@example.test';
const received = (e: ContactEmailEvent) => ({
  id: e.emailId,
  from: 'sender@example.test',
  to: [CONTACT_ADDRESS],
  subject: 'Local contact',
  text: 'Exact saved body',
  html: null,
  attachments: [],
  reply_to: [],
});
const providerId = randomUUID();
describe.skipIf(!PG_ENABLED)('contact email durable service outbox', () => {
  beforeAll(async () => {
    h = await openPgHarness();
    owner = h.owner;
    service = h.app.servicePool;
    ordinary = h.app.pool;
    store = createPgContactEmailStore(service);
  }, 30_000);
  beforeEach(async () => { await resetHarness(h); });
  afterAll(async () => { await h?.close(); });
  it('retains service-only outbox access without new grants', async () => {
    expect(h).toBeDefined();
    expect((await service.query('SELECT current_user role')).rows[0].role).toBe('app_service');
    await expect(ordinary.query('SELECT * FROM outbox')).rejects.toMatchObject({ code: '42501' });
    await expect(
      ordinary.query(
        "INSERT INTO outbox(id,type,payload,created_at) VALUES('forbidden','contact_email','{}',0)",
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
  it('concurrent claims create exactly one row and one live claimant', async () => {
    const e = event();
    const claims = await Promise.all([
      store.claim(e, destination, 1000),
      store.claim(e, destination, 1000),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(
      (
        await service.query('SELECT count(*)::int n FROM outbox WHERE id=$1', [
          'contact_email:' + e.emailId,
        ])
      ).rows[0].n,
    ).toBe(1);
  });
  it('expired claim is recoverable; stale claimant cannot prepare or complete', async () => {
    const e = event(),
      first = (await store.claim(e, destination, 1000))!,
      next = (await store.claim(e, destination, 62000))!;
    expect(next.claimId).not.toBe(first.claimId);
    await expect(
      store.prepare(
        first,
        { from: CONTACT_ADDRESS, to: [destination], subject: 'x', text: 'x', reply_to: [] },
        62000,
      ),
    ).rejects.toThrow('busy');
    await expect(store.sent(first, providerId, 62000)).rejects.toThrow('busy');
  });
  it('native provider calls see committed claim and prepared message, with no provider transaction held', async () => {
    const e = event();
    const forward = createContactEmailService(
      store,
      {
        async receive() {
          const r = await service.query('SELECT payload FROM outbox WHERE id=$1', [
            'contact_email:' + e.emailId,
          ]);
          expect(r.rows[0].payload.status).toBe('processing');
          expect(await store.claim(e, destination, 1000)).toBeNull();
          return received(e);
        },
        async send(message) {
          const r = await service.query('SELECT payload FROM outbox WHERE id=$1', [
            'contact_email:' + e.emailId,
          ]);
          expect(r.rows[0].payload.message).toEqual(message);
          expect(r.rows[0].payload.sendStartedAt).toBe(1000);
          return providerId;
        },
      },
      destination,
      () => 1000,
    );
    expect(await forward.acceptVerified(e)).toEqual({ status: 'forwarded', id: providerId });
  });
  it('lost provider response recovers same immutable request/key; already-sent duplicate causes no send', async () => {
    const e = event(),
      sends: unknown[] = [];
    const receive = vi.fn(async () => received(e)),
      send = vi.fn(async (message, key) => {
        sends.push({ message: structuredClone(message), key });
        if (sends.length === 1) throw Error('lost');
        return providerId;
      });
    const forward = createContactEmailService(store, { receive, send }, destination, () => 1000);
    await expect(forward.acceptVerified(e)).rejects.toThrow('provider');
    await forward.acceptVerified(e);
    await forward.acceptVerified({ ...e, eventId: 'msg_another_delivery' });
    expect(sends).toHaveLength(2);
    expect(sends[0]).toEqual(sends[1]);
    expect(receive).toHaveBeenCalledTimes(1);
    const r = await service.query('SELECT payload,processed_at FROM outbox WHERE id=$1', [
      'contact_email:' + e.emailId,
    ]);
    expect(r.rows[0].payload.status).toBe('sent');
    expect(Number(r.rows[0].processed_at)).toBe(1000);
  });
  it('process restart reuses prepared payload and does not refetch or replace original body', async () => {
    const e = event();
    const first = createContactEmailService(
      store,
      {
        receive: async () => received(e),
        send: async () => {
          throw Error('lost');
        },
      },
      destination,
      () => 1000,
    );
    await expect(first.acceptVerified(e)).rejects.toThrow();
    const receive = vi.fn(async () => ({ ...received(e), text: 'new unwanted body' })),
      send = vi.fn(async (_message: ContactForward, _key: string) => providerId);
    const restarted = createContactEmailService(
      createPgContactEmailStore(service),
      { receive, send },
      destination,
      () => 2000,
    );
    await restarted.acceptVerified(e);
    expect(receive).not.toHaveBeenCalled();
    expect(send.mock.calls[0]![0]!.text).toContain('Exact saved body');
  });
  it('beyond retention horizon remains unprocessed and blocks ambiguous resend durably', async () => {
    const e = event();
    let clock = 1000;
    const send = vi.fn(async () => {
      throw Error('lost');
    });
    const forward = createContactEmailService(
      store,
      { receive: async () => received(e), send },
      destination,
      () => clock,
    );
    await expect(forward.acceptVerified(e)).rejects.toThrow();
    clock += CONTACT_RETRY_WINDOW_MS;
    await expect(forward.acceptVerified(e)).rejects.toThrow('reconcile');
    expect(send).toHaveBeenCalledTimes(1);
    const r = await service.query(
      'SELECT payload,processed_at,dead_lettered_at FROM outbox WHERE id=$1',
      ['contact_email:' + e.emailId],
    );
    expect(r.rows[0].payload.status).toBe('blocked');
    expect(r.rows[0].processed_at).toBeNull();
    expect(Number(r.rows[0].dead_lettered_at)).toBe(clock);
  });
  it('destination change cannot adopt or reroute a queued message', async () => {
    const e = event();
    await store.claim(e, destination, 1000);
    await expect(store.claim(e, 'another@example.test', 62000)).rejects.toThrow('binding');
    const r = await service.query('SELECT payload FROM outbox WHERE id=$1', [
      'contact_email:' + e.emailId,
    ]);
    expect(r.rows[0].payload.destination).toBe(destination);
  });
  it('completion failure remains retryable with same request, without claiming forwarding success', async () => {
    const e = event();
    const fail = vi.fn().mockRejectedValueOnce(Error('commit lost')).mockImplementation(store.sent);
    const send = vi.fn(async () => providerId),
      forward = createContactEmailService(
        { ...store, sent: fail },
        { receive: async () => received(e), send },
        destination,
        () => 1000,
      );
    await expect(forward.acceptVerified(e)).rejects.toThrow('provider');
    await forward.acceptVerified(e);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  });
  it('contact operations cannot process or alter unrelated outbox topics', async () => {
    await service.query(
      "INSERT INTO outbox(id,type,payload,created_at,attempts) VALUES('local_notification','notification','{}',1000,0),('local_feedback','site.feedback','{}',1000,0)",
    );
    const e = event();
    await createContactEmailService(
      store,
      { receive: async () => received(e), send: async () => providerId },
      destination,
      () => 1000,
    ).acceptVerified(e);
    const rows = (
      await service.query(
        "SELECT id,payload,processed_at,attempts FROM outbox WHERE id IN ('local_notification','local_feedback') ORDER BY id",
      )
    ).rows;
    expect(rows).toHaveLength(2);
    expect(
      rows.every(
        (r) => r.processed_at === null && r.attempts === 0 && JSON.stringify(r.payload) === '{}',
      ),
    ).toBe(true);
  });
});
