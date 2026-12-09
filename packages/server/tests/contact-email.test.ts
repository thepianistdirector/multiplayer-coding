import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CONTACT_ADDRESS,
  CONTACT_MESSAGE_BYTES,
  CONTACT_RETRY_WINDOW_MS,
  ContactEmailError,
  buildContactForward,
  contactEmailConfigFromEnv,
  createContactEmailService,
  createResendContactProvider,
  readContactBody,
  verifyContactEmailWebhook,
  type ContactEmailJob,
  type ContactEmailStore,
} from '../src/contact-email.js';

const secret = 'whsec_' + Buffer.alloc(32, 7).toString('base64');
const emailId = '11111111-1111-4111-8111-111111111111',
  providerId = '22222222-2222-4222-8222-222222222222';
const event = { eventId: 'msg_local', emailId };
const received = {
  id: emailId,
  from: 'A Sender <sender@example.test>',
  to: [CONTACT_ADDRESS],
  subject: 'Original subject',
  text: 'Exact original text\r\nsecond line',
  html: '<p>Original <strong>HTML</strong></p>',
  reply_to: ['Reply <reply@example.test>'],
  attachments: [
    { id: 'attachment', filename: 'not-fetched.pdf', download_url: 'http://private.invalid' },
  ],
};
const raw = Buffer.from(
  JSON.stringify({ type: 'email.received', data: { email_id: emailId, to: [CONTACT_ADDRESS] } }),
);
function headers(body = raw, time = 1_000) {
  return {
    id: event.eventId,
    timestamp: String(time),
    signature:
      'v1,' +
      createHmac('sha256', Buffer.alloc(32, 7))
        .update(`${event.eventId}.${time}.`)
        .update(body)
        .digest('base64'),
  };
}
function memory() {
  let saved: ContactEmailJob | null = null;
  const store: ContactEmailStore = {
    async claim(e, destination, at) {
      if (saved?.status === 'sent') return structuredClone(saved);
      if (saved?.status === 'processing' && saved.claimedUntil > at) return null;
      saved = {
        ...(saved ?? {
          version: 1,
          id: 'contact_email:' + e.emailId,
          event: e,
          destination,
          message: null,
          providerId: null,
          sendStartedAt: null,
        }),
        status: 'processing',
        claimId: 'claim',
        claimedUntil: at + 60_000,
      };
      return structuredClone(saved);
    },
    async prepare(job, message, at) {
      saved = { ...job, message: structuredClone(message), sendStartedAt: at };
      return structuredClone(saved);
    },
    async sent(job, id) {
      saved = { ...job, status: 'sent', providerId: id };
    },
    async retry() {
      if (saved) saved.status = 'queued';
    },
  };
  return { store, saved: () => saved };
}
describe('contact email boundary', () => {
  it('disabled by default and requires a separately configured destination', () => {
    expect(contactEmailConfigFromEnv({})).toBeNull();
    expect(
      contactEmailConfigFromEnv({
        CONTACT_EMAIL_MODE: 'disabled',
        RESEND_CONTACT_API_KEY: 'ignored',
      }),
    ).toBeNull();
    for (const destination of [
      undefined,
      CONTACT_ADDRESS,
      'other@example.test\r\nBcc: x@example.test',
    ])
      expect(() =>
        contactEmailConfigFromEnv({
          CONTACT_EMAIL_MODE: 'resend',
          CONTACT_EMAIL_TO: destination,
          RESEND_CONTACT_API_KEY: 'synthetic',
          RESEND_CONTACT_WEBHOOK_SECRET: secret,
        }),
      ).toThrow();
  });
  it('accepts the official Svix manual verification vector without parsing unverified data', () => {
    expect(
      verifyContactEmailWebhook(
        Buffer.from('{"event_type":"ping","data":{"success":true}}'),
        {
          id: 'msg_loFOjxBNrRLzqYUf',
          timestamp: '1731705121',
          signature: 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
        },
        'whsec_plJ3nmyCDGBKInavdOK15jsl',
        1731705121_000,
      ),
    ).toBeNull();
  });
  it('verifies exact bytes, rotation signatures and rejects mutations', () => {
    expect(verifyContactEmailWebhook(raw, headers(), secret, 1_000_000)).toEqual(event);
    expect(
      verifyContactEmailWebhook(
        raw,
        { ...headers(), signature: 'v2,ignored ' + headers().signature },
        secret,
        1_000_000,
      ),
    ).toEqual(event);
    expect(() =>
      verifyContactEmailWebhook(
        Buffer.concat([raw, Buffer.from(' ')]),
        headers(),
        secret,
        1_000_000,
      ),
    ).toThrow('signature');
  });
  it('rejects both stale and future timestamps and oversized body', () => {
    for (const at of [699_000, 1_301_000])
      expect(() => verifyContactEmailWebhook(raw, headers(), secret, at)).toThrow('signature');
    expect(() =>
      verifyContactEmailWebhook(new Uint8Array(65_537), headers(), secret, 1_000_000),
    ).toThrow('limit');
  });
  it('ignores unrelated events or recipient suffixes after signature check', () => {
    for (const data of [
      { type: 'email.sent', data: {} },
      { type: 'email.received', data: { email_id: emailId, to: ['hello+spam@tanduna.com'] } },
    ]) {
      const bytes = Buffer.from(JSON.stringify(data));
      expect(verifyContactEmailWebhook(bytes, headers(bytes), secret, 1_000_000)).toBeNull();
    }
  });
  it('accepts exact contact in Cc/Bcc without forwarding other recipients', () => {
    for (const key of ['cc', 'bcc']) {
      const bytes = Buffer.from(
        JSON.stringify({
          type: 'email.received',
          data: { email_id: emailId, to: ['other@example.test'], [key]: [CONTACT_ADDRESS] },
        }),
      );
      expect(verifyContactEmailWebhook(bytes, headers(bytes), secret, 1_000_000)).toEqual(event);
      expect(
        buildContactForward(
          { ...received, to: ['other@example.test'], [key]: [CONTACT_ADDRESS] },
          event,
          'owner@example.test',
        ).to,
      ).toEqual(['owner@example.test']);
    }
  });
  it('forwards only to configured destination, preserves original subject/body and validates reply-to', () => {
    const message = buildContactForward(received, event, 'owner@example.test');
    expect(message.to).toEqual(['owner@example.test']);
    expect(message.from).toBe(CONTACT_ADDRESS);
    expect(message.subject).toBe(received.subject);
    expect(message.text).toContain(received.text);
    expect(message.html).toContain(received.html);
    expect(message.reply_to).toEqual(['reply@example.test']);
    expect(message.text).toContain('Attachments are not forwarded (1 recorded).');
    expect(message).not.toHaveProperty('attachments');
    expect(JSON.stringify(message)).not.toContain('http://private.invalid');
  });
  it('recognizes a named exact recipient and marks automated forwarding', () => {
    const data = { ...received, to: ['Tanduna <hello@tanduna.com>'] };
    const message = buildContactForward(data, event, 'owner@example.test');
    expect(message.headers).toEqual({
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'All',
    });
    expect(message.to).toEqual(['owner@example.test']);
  });
  it('rejects identity substitution, header injection and recipient loops', () => {
    for (const input of [
      { ...received, id: providerId },
      { ...received, to: ['other@tanduna.com'] },
      { ...received, from: 'x@example.test\r\nBcc: injected@example.test' },
      { ...received, subject: 'x\nBcc: y' },
      { ...received, reply_to: ['mailto:bad@example.test'] },
    ])
      expect(() => buildContactForward(input, event, 'owner@example.test')).toThrow();
    expect(() => buildContactForward(received, event, CONTACT_ADDRESS)).toThrow();
  });
  it('bounds fetched body, forward size and stalled response reads', async () => {
    await expect(readContactBody(new Response('abcdef').body, 5)).rejects.toThrow('limit');
    await expect(readContactBody(new ReadableStream({ start() {} }), 5, 5)).rejects.toThrow(
      'provider',
    );
    expect(() =>
      buildContactForward(
        { ...received, text: 'a'.repeat(CONTACT_MESSAGE_BYTES) },
        event,
        'owner@example.test',
      ),
    ).toThrow('limit');
  });
  it('uses only receiving and send endpoints, rejects redirects, preserves key', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(received))
      .mockResolvedValueOnce(Response.json({ id: providerId }));
    const p = createResendContactProvider('synthetic', fetcher);
    expect(await p.receive(emailId)).toEqual(received);
    await p.send(
      buildContactForward(received, event, 'owner@example.test'),
      'contact-email/' + emailId,
    );
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      `https://api.resend.com/emails/receiving/${emailId}?html_format=cid`,
      'https://api.resend.com/emails',
    ]);
    expect(fetcher.mock.calls.every((c) => c[1]?.redirect === 'manual')).toBe(true);
    expect(fetcher.mock.calls[1]![1]!.headers).toMatchObject({
      'Idempotency-Key': 'contact-email/' + emailId,
    });
  });
  it('provider errors reveal no body or key and oversized JSON is refused', async () => {
    const p = createResendContactProvider(
      'secret',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('private-provider-details', { status: 403 })),
    );
    await expect(p.receive(emailId)).rejects.toEqual(new ContactEmailError('provider'));
    const huge = createResendContactProvider(
      'secret',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json({ text: 'x'.repeat(CONTACT_MESSAGE_BYTES) })),
    );
    await expect(huge.receive(emailId)).rejects.toThrow('limit');
  });
  it('lost send response retries stored identical body/key without refetch; saved success repeats without writes', async () => {
    const { store, saved } = memory();
    const sends: unknown[] = [];
    const receive = vi.fn().mockResolvedValue(received),
      send = vi.fn(async (message, key) => {
        sends.push({ message: structuredClone(message), key });
        if (sends.length === 1) throw Error('connection lost');
        return providerId;
      });
    const service = createContactEmailService(
      store,
      { receive, send },
      'owner@example.test',
      () => 1_000_000,
    );
    await expect(service.acceptVerified(event)).rejects.toThrow('provider');
    expect(saved()?.message).not.toBeNull();
    expect(await service.acceptVerified(event)).toEqual({ status: 'forwarded', id: providerId });
    expect(sends[1]).toEqual(sends[0]);
    expect(receive).toHaveBeenCalledTimes(1);
    await service.acceptVerified(event);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('does not send before durable preparation, or after idempotency horizon', async () => {
    const { store } = memory();
    const send = vi.fn().mockResolvedValue(providerId);
    const service = createContactEmailService(
      {
        ...store,
        prepare: async () => {
          throw Error('disk');
        },
      },
      { receive: async () => received, send },
      'owner@example.test',
      () => 1_000_000,
    );
    await expect(service.acceptVerified(event)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    let at = 1_000_000;
    const m = memory();
    const ambiguous = vi.fn().mockRejectedValue(Error('lost'));
    const retry = createContactEmailService(
      m.store,
      { receive: async () => received, send: ambiguous },
      'owner@example.test',
      () => at,
    );
    await expect(retry.acceptVerified(event)).rejects.toThrow();
    at += CONTACT_RETRY_WINDOW_MS;
    await expect(retry.acceptVerified(event)).rejects.toThrow('reconcile');
    expect(ambiguous).toHaveBeenCalledTimes(1);
  });
  it('captures caller event identity before asynchronous work', async () => {
    const m = memory();
    let resume!: () => void;
    const wait = new Promise<void>((r) => (resume = r)),
      claim = m.store.claim;
    m.store.claim = async (...args) => {
      await wait;
      return claim(...args);
    };
    const receive = vi.fn().mockResolvedValue(received),
      mutable = { ...event };
    const service = createContactEmailService(
      m.store,
      { receive, send: async () => providerId },
      'owner@example.test',
      () => 1_000_000,
    );
    const pending = service.acceptVerified(mutable);
    mutable.emailId = providerId;
    resume();
    await pending;
    expect(receive).toHaveBeenCalledWith(emailId);
  });
});
