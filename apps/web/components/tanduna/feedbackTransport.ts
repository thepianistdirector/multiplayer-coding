import type { FeedbackResult } from './feedbackState';

/** Bound on the whole exchange: connection, response headers and reading the JSON body. */
export const POST_TIMEOUT_MS = 20_000;

const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

export interface TransportOptions {
  /** Injectable for tests; defaults to the browser's same-origin fetch. */
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

/**
 * Same-origin JSON POST that never throws and always settles within the deadline.
 * A deadline aborts the request (which also cancels the body read in browsers)
 * and resolves as a transport failure, so the reducer treats it as unconfirmed
 * with the original snapshot and nonce kept. A transport that ignores the abort
 * signal is still bounded by the race; its late promise is observed and dropped,
 * never rethrown, and never used to send anything again.
 */
export async function postJson(path: string, body: unknown, options: TransportOptions = {}): Promise<FeedbackResult> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? POST_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve('timeout');
    }, timeoutMs);
  });

  const work: Promise<FeedbackResult> = (async (): Promise<FeedbackResult> => {
    let response: Response;
    try {
      response = await fetchImpl(path, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(body),
        credentials: 'same-origin',
        signal: controller.signal,
      });
    } catch {
      return { kind: 'transport' };
    }
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      parsed = undefined;
    }
    let retryAfter: string | null = null;
    try {
      retryAfter = response.headers.get('retry-after');
    } catch {
      retryAfter = null;
    }
    return { kind: 'http', status: response.status, body: parsed, retryAfter };
  })().catch((): FeedbackResult => ({ kind: 'transport' }));

  try {
    const outcome = await Promise.race([work, deadline]);
    return outcome === 'timeout' ? { kind: 'transport' } : outcome;
  } finally {
    clearTimeout(timer);
  }
}
