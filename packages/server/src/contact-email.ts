import { createHmac, timingSafeEqual } from 'node:crypto';

export const CONTACT_ADDRESS = 'hello@tanduna.com';
export const CONTACT_WEBHOOK_BYTES = 64 * 1024;
export const CONTACT_MESSAGE_BYTES = 1024 * 1024;
export const CONTACT_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
export const CONTACT_CLAIM_MS = 60_000;
export class ContactEmailError extends Error {
  constructor(
    public readonly code:
      | 'disabled'
      | 'invalid'
      | 'signature'
      | 'limit'
      | 'provider'
      | 'busy'
      | 'reconcile'
      | 'binding',
  ) {
    super(code);
  }
}
export interface ContactEmailConfig {
  mode: 'resend';
  destination: string;
  apiKey: string;
  webhookSecret: string;
}
export type ContactEmailHeaders = {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
};
export interface ContactEmailEvent {
  eventId: string;
  emailId: string;
}
export interface ContactForward {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html?: string;
  reply_to: string[];
  headers?: Record<string, string>;
}
export interface ContactEmailJob {
  version: 1;
  id: string;
  event: ContactEmailEvent;
  destination: string;
  status: 'processing' | 'queued' | 'sent' | 'blocked';
  claimId: string;
  claimedUntil: number;
  sendStartedAt: number | null;
  message: ContactForward | null;
  providerId: string | null;
}
export interface ContactEmailStore {
  claim(event: ContactEmailEvent, destination: string, at: number): Promise<ContactEmailJob | null>;
  prepare(job: ContactEmailJob, message: ContactForward, at: number): Promise<ContactEmailJob>;
  sent(job: ContactEmailJob, providerId: string, at: number): Promise<void>;
  retry(job: ContactEmailJob, reason: string): Promise<void>;
}
export interface ContactEmailProvider {
  receive(emailId: string): Promise<unknown>;
  send(message: ContactForward, idempotencyKey: string): Promise<string>;
}
export interface ContactEmailService {
  readonly destination: string;
  acceptVerified(event: ContactEmailEvent): Promise<{ status: 'forwarded'; id: string }>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function mailbox(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 254 ||
    !/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/.test(
      value,
    )
  )
    throw new ContactEmailError('invalid');
  return value;
}
function hasContactRecipient(value: Record<string, unknown>): boolean {
  const recipients: string[] = [];
  for (const key of ['to', 'cc', 'bcc']) {
    const list = value[key];
    if (list === undefined && key !== 'to') continue;
    if (!Array.isArray(list) || list.length > 50 || !list.every((item) => typeof item === 'string'))
      throw new ContactEmailError('invalid');
    recipients.push(...list);
  }
  return recipients.some((item) => address(item).toLowerCase() === CONTACT_ADDRESS);
}
function hasHeaderControl(value: string): boolean {
  return [...value].some(
    (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
  );
}
function address(value: unknown): string {
  if (typeof value !== 'string' || value.length > 512 || hasHeaderControl(value))
    throw new ContactEmailError('invalid');
  const angle = /^[^<>]*<([^<>]+)>$/.exec(value);
  return mailbox(angle ? angle[1] : value);
}
function secretBytes(secret: string): Buffer {
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret)) throw new ContactEmailError('disabled');
  const raw = secret.slice(6),
    bytes = Buffer.from(raw, 'base64');
  if (
    bytes.length < 16 ||
    bytes.length > 64 ||
    bytes.toString('base64').replace(/=+$/, '') !== raw.replace(/=+$/, '')
  )
    throw new ContactEmailError('disabled');
  return bytes;
}
export function contactEmailConfigFromEnv(
  env: Record<string, string | undefined>,
): ContactEmailConfig | null {
  if (env.CONTACT_EMAIL_MODE === undefined || env.CONTACT_EMAIL_MODE === 'disabled') return null;
  if (env.CONTACT_EMAIL_MODE !== 'resend') throw new ContactEmailError('disabled');
  const destination = mailbox(env.CONTACT_EMAIL_TO);
  if (
    destination.toLowerCase() === CONTACT_ADDRESS ||
    !env.RESEND_CONTACT_API_KEY ||
    /\s/.test(env.RESEND_CONTACT_API_KEY) ||
    env.RESEND_CONTACT_API_KEY.length > 512 ||
    !env.RESEND_CONTACT_WEBHOOK_SECRET
  )
    throw new ContactEmailError('disabled');
  secretBytes(env.RESEND_CONTACT_WEBHOOK_SECRET);
  return {
    mode: 'resend',
    destination,
    apiKey: env.RESEND_CONTACT_API_KEY,
    webhookSecret: env.RESEND_CONTACT_WEBHOOK_SECRET,
  };
}
/** Svix HMAC covers the exact raw bytes, message ID and attempt timestamp. No parsed JSON before verification. */
export function verifyContactEmailWebhook(
  raw: Uint8Array,
  headers: ContactEmailHeaders,
  secret: string,
  at = Date.now(),
): ContactEmailEvent | null {
  if (raw.byteLength > CONTACT_WEBHOOK_BYTES) throw new ContactEmailError('limit');
  const { id, timestamp, signature } = headers;
  if (
    !id ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    !timestamp ||
    !/^\d{1,12}$/.test(timestamp) ||
    !signature ||
    signature.length > 2048 ||
    Math.abs(Math.floor(at / 1000) - Number(timestamp)) > 300
  )
    throw new ContactEmailError('signature');
  const expected = createHmac('sha256', secretBytes(secret))
    .update(`${id}.${timestamp}.`)
    .update(raw)
    .digest();
  const valid = signature.split(' ').some((part) => {
    const match = /^v1,([A-Za-z0-9+/]{43}=)$/.exec(part);
    if (!match) return false;
    const actual = Buffer.from(match[1]!, 'base64');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
  if (!valid) throw new ContactEmailError('signature');
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw new ContactEmailError('invalid');
  }
  if (!record(value)) throw new ContactEmailError('invalid');
  if (value.type !== 'email.received') return null;
  const data = value.data;
  if (!record(data) || typeof data.email_id !== 'string' || !UUID.test(data.email_id))
    throw new ContactEmailError('invalid');
  // No plus addressing, suffix match or sender-selected forwarding destination.
  if (!hasContactRecipient(data)) return null;
  return { eventId: id, emailId: data.email_id.toLowerCase() };
}
export async function readContactBody(
  body: ReadableStream<Uint8Array> | null,
  maximum: number,
  timeoutMs = 10_000,
): Promise<Uint8Array> {
  if (!body) throw new ContactEmailError('invalid');
  const reader = body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ContactEmailError('provider')), timeoutMs);
  });
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), timeout]);
      if (done) break;
      size += value.byteLength;
      if (size > maximum) throw new ContactEmailError('limit');
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
export function buildContactForward(
  value: unknown,
  event: ContactEmailEvent,
  destination: string,
): ContactForward {
  if (!record(value) || value.id !== event.emailId || !hasContactRecipient(value))
    throw new ContactEmailError('binding');
  mailbox(destination);
  if (destination.toLowerCase() === CONTACT_ADDRESS) throw new ContactEmailError('binding');
  const sender = address(value.from);
  if (
    typeof value.subject !== 'string' ||
    value.subject.length > 998 ||
    hasHeaderControl(value.subject)
  )
    throw new ContactEmailError('invalid');
  if (
    (value.text !== null && typeof value.text !== 'string') ||
    (value.html !== null && typeof value.html !== 'string') ||
    !Array.isArray(value.attachments) ||
    value.attachments.length > 100 ||
    (value.reply_to !== undefined && (!Array.isArray(value.reply_to) || value.reply_to.length > 10))
  )
    throw new ContactEmailError('invalid');
  const replies = (
    Array.isArray(value.reply_to) && value.reply_to.length ? value.reply_to : [sender]
  ).map(address);
  const notice = `Forwarded contact email to ${CONTACT_ADDRESS}\nOriginal From: ${String(value.from)}\nOriginal Subject: ${value.subject}\nAttachments are not forwarded (${value.attachments.length} recorded). Retrieve the original in Resend if needed.\n\n`;
  const text =
    notice +
    (typeof value.text === 'string'
      ? value.text
      : 'The original message is HTML-only; see the HTML part.');
  const message: ContactForward = {
    from: CONTACT_ADDRESS,
    to: [destination],
    subject: value.subject,
    text,
    reply_to: replies,
    headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
  };
  if (typeof value.html === 'string')
    message.html = `<pre>${escapeHtml(notice)}</pre>${value.html}`;
  if (Buffer.byteLength(JSON.stringify(message)) > CONTACT_MESSAGE_BYTES)
    throw new ContactEmailError('limit');
  return message;
}
/** Fixed API origin only; raw/attachment URLs in provider JSON are never fetched. */
export function createResendContactProvider(
  apiKey: string,
  fetcher: typeof fetch = fetch,
): ContactEmailProvider {
  async function request(path: string, init: RequestInit): Promise<unknown> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ContactEmailError('provider'));
      }, 10_000);
    });
    try {
      return await Promise.race([
        (async () => {
          const response = await fetcher(`https://api.resend.com${path}`, {
            ...init,
            redirect: 'manual', // Workers reject 'error'; a 3xx fails the ok check below
            signal: controller.signal,
            headers: {
              ...init.headers,
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
          });
          if (
            !response.ok ||
            !response.headers.get('content-type')?.toLowerCase().includes('application/json')
          ) {
            void response.body?.cancel().catch(() => {});
            throw new ContactEmailError('provider');
          }
          const raw = await readContactBody(response.body, CONTACT_MESSAGE_BYTES);
          return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)) as unknown;
        })(),
        timeout,
      ]);
    } catch (error) {
      if (error instanceof ContactEmailError) throw error;
      throw new ContactEmailError('provider');
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    receive: (emailId) => {
      if (!UUID.test(emailId)) throw new ContactEmailError('invalid');
      return request(`/emails/receiving/${emailId}?html_format=cid`, { method: 'GET' });
    },
    async send(message, key) {
      const result = await request('/emails', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify(message),
      });
      if (!record(result) || typeof result.id !== 'string' || !UUID.test(result.id))
        throw new ContactEmailError('provider');
      return result.id;
    },
  };
}
/** Trusted webhook seam only. HTTP must verify BEFORE obtaining this service or initializing its DB. */
export function createContactEmailService(
  store: ContactEmailStore,
  provider: ContactEmailProvider,
  destination: string,
  clock = Date.now,
): ContactEmailService {
  mailbox(destination);
  if (destination.toLowerCase() === CONTACT_ADDRESS) throw new ContactEmailError('binding');
  return {
    destination,
    async acceptVerified(event) {
      event = { ...event };
      if (!UUID.test(event.emailId) || !/^[A-Za-z0-9_-]{1,128}$/.test(event.eventId))
        throw new ContactEmailError('invalid');
      let job = await store.claim({ ...event }, destination, clock());
      if (!job) throw new ContactEmailError('busy');
      if (job.status === 'sent' && job.providerId)
        return { status: 'forwarded', id: job.providerId };
      if (job.status !== 'processing') throw new ContactEmailError('reconcile');
      try {
        if (!job.message)
          job = await store.prepare(
            job,
            buildContactForward(await provider.receive(event.emailId), event, destination),
            clock(),
          );
        if (
          job.sendStartedAt === null ||
          clock() - job.sendStartedAt >= CONTACT_RETRY_WINDOW_MS ||
          clock() >= job.claimedUntil
        )
          throw new ContactEmailError('reconcile');
        const id = await provider.send(job.message!, `contact-email/${event.emailId}`);
        await store.sent(job, id, clock());
        return { status: 'forwarded', id };
      } catch (error) {
        await store.retry(job, error instanceof ContactEmailError ? error.code : 'provider');
        throw error instanceof ContactEmailError ? error : new ContactEmailError('provider');
      }
    },
  };
}
