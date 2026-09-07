import { isDomainError } from '@multiplayer/domain';
import { assertSameOrigin, OriginError } from './origin';
import { clientIp, consumeRateLimit } from './rate-limit';

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
// Covers the maximum closed input even when every UTF-16 unit is JSON-escaped.
const BODY_LIMIT = 32 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type FeedbackResult = { nonce: string; status: 'SENT' | 'PENDING' | 'REJECTED' | 'NOT_FOUND' };
export interface FeedbackHttpApp {
  submitFeedback(input: { nonce: string; message: string; email?: string }, context: { clientAddress: string }): Promise<FeedbackResult>;
  getFeedbackStatus(nonce: string): Promise<FeedbackResult>;
}
class InputError extends Error {
  constructor(readonly status: number) { super('Invalid feedback request'); }
}
function error(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status, headers: HEADERS });
}
async function body(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw new InputError(415);
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > BODY_LIMIT)) throw new InputError(413);
  if (!request.body) throw new InputError(400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > BODY_LIMIT) { await reader.cancel(); throw new InputError(413); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new InputError(400); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new InputError(400);
  return parsed as Record<string, unknown>;
}

/** Public site intake only: no profile, page content, session or provider identity is exported. */
export async function handleFeedback(
  request: Request,
  getApp: () => Promise<FeedbackHttpApp>,
  operation: 'submit' | 'status',
): Promise<Response> {
  try {
    assertSameOrigin(request);
    const input = await body(request);
    const allowed = operation === 'submit' ? ['nonce', 'message', 'email'] : ['nonce'];
    if (Object.keys(input).some((key) => !allowed.includes(key)) || typeof input.nonce !== 'string' || !UUID.test(input.nonce)) throw new InputError(400);
    const nonce = input.nonce.toLowerCase();
    if (operation === 'submit' && (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 4000 || (input.email !== undefined && (typeof input.email !== 'string' || input.email.length > 254)))) throw new InputError(400);
    const address = clientIp(request);
    // An early per-process ceiling; durable submission admission remains in the server.
    const admission = consumeRateLimit(`feedback:${operation}:${address}`, 30, 60_000);
    if (!admission.ok) return Response.json({ error: { code: 'THROTTLED', message: 'Please wait before trying again.' } }, { status: 429, headers: { ...HEADERS, 'Retry-After': String(admission.retryAfterSec) } });
    const app = await getApp();
    const result = operation === 'submit'
      ? await app.submitFeedback({ nonce, message: input.message as string, ...(input.email === undefined ? {} : { email: input.email as string }) }, { clientAddress: address })
      : await app.getFeedbackStatus(nonce);
    if (result.nonce !== nonce || !['SENT', 'PENDING', 'REJECTED', 'NOT_FOUND'].includes(result.status)) throw new Error('Invalid feedback response');
    const status = { SENT: 200, PENDING: 202, REJECTED: 422, NOT_FOUND: 404 }[result.status];
    return Response.json({ nonce: result.nonce, status: result.status }, { status, headers: HEADERS });
  } catch (failure) {
    if (failure instanceof OriginError) return error(403, 'INVALID_ORIGIN', 'Invalid origin.');
    if (failure instanceof InputError) return error(failure.status, 'INVALID_INPUT', 'Check your feedback and try again.');
    if (isDomainError(failure)) {
      if (failure.code === 'INVALID_INPUT') return error(400, 'INVALID_INPUT', 'Check your feedback and try again.');
      if (failure.code === 'NOT_FOUND') return error(404, 'NOT_FOUND', 'Submission not found.');
      if (failure.code === 'CONFLICT') return error(409, 'CONFLICT', 'This submission has different saved content.');
      if (failure.code === 'QUOTA_EXCEEDED' || failure.code === 'PROVIDER_LIMIT') {
        const delay = failure.details.retryAfterSeconds;
        const retryAfter = typeof delay === 'number' && Number.isFinite(delay) && delay > 0
          ? String(Math.min(3600, Math.ceil(delay))) : null;
        return Response.json({ error: { code: 'THROTTLED', message: 'Please wait before trying again.' } }, {
          status: 429, headers: { ...HEADERS, ...(retryAfter === null ? {} : { 'Retry-After': retryAfter }) },
        });
      }
    }
    return error(503, 'UNAVAILABLE', 'Delivery could not be confirmed. Keep this message and check again.');
  }
}
