const DEFAULT_TIMEOUT_MS = 2_000;
const CAPTURE_PATH = '/i/v0/e/';
const RESERVED_PROPERTY_KEYS = new Set(['api_key', 'distinct_id', 'event', 'timestamp']);

export type PollAnalyticsEventName =
  | 'proposal created'
  | 'poll opened'
  | 'poll vote cast'
  | 'proposal decided';

export type AnalyticsProperty = string | number | boolean | null;

export interface PollAnalyticsEvent {
  event: PollAnalyticsEventName;
  distinctId: string;
  properties: Record<string, AnalyticsProperty>;
}

export type AnalyticsDeliveryResult =
  | { status: 'disabled' }
  | { status: 'accepted'; httpStatus: number }
  | {
      status: 'failed';
      reason: 'configuration' | 'timeout' | 'network' | 'provider' | 'unexpected';
      httpStatus?: number;
    };

export interface AnalyticsAdapter {
  mode: 'disabled' | 'posthog';
  capture(event: PollAnalyticsEvent): Promise<AnalyticsDeliveryResult>;
}

export interface AnalyticsFetchResponse {
  ok: boolean;
  status: number;
}

export interface AnalyticsFetchInit {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
}

export type AnalyticsFetch = (
  url: string,
  init: AnalyticsFetchInit,
) => Promise<AnalyticsFetchResponse>;

export type AnalyticsAdapterOptions =
  | { mode?: 'disabled' }
  | {
      mode: 'posthog';
      host: string;
      projectToken: string;
      fetch?: AnalyticsFetch;
      timeoutMs?: number;
      now?: () => Date;
    };

export function createAnalyticsAdapter(options: AnalyticsAdapterOptions = {}): AnalyticsAdapter {
  if (options.mode !== 'posthog') {
    return {
      mode: 'disabled',
      async capture() {
        return { status: 'disabled' };
      },
    };
  }

  const endpoint = postHogEndpoint(options.host);
  const projectToken = normalizeString(options.projectToken);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchAnalytics = options.fetch ?? (globalThis.fetch as AnalyticsFetch | undefined);
  const now = options.now ?? (() => new Date());
  const configured =
    endpoint !== null &&
    projectToken !== null &&
    Number.isSafeInteger(timeoutMs) &&
    timeoutMs > 0 &&
    typeof fetchAnalytics === 'function' &&
    typeof now === 'function';

  return {
    mode: 'posthog',
    async capture(event) {
      if (!configured || !endpoint || !projectToken || !fetchAnalytics) {
        return { status: 'failed', reason: 'configuration' };
      }

      const controller = new AbortController();
      const fetchOutcome = Promise.resolve()
        .then(() =>
          fetchAnalytics(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              api_key: projectToken,
              distinct_id: event.distinctId,
              event: event.event,
              properties: analyticsProperties(event.properties),
              timestamp: now().toISOString(),
            }),
            signal: controller.signal,
          }),
        )
        .then(
          (response) => ({ kind: 'response' as const, response }),
          () => ({ kind: 'network-error' as const }),
        );
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let timeoutExpired = false;
      const timeoutOutcome = new Promise<{ kind: 'timeout' }>((resolve) => {
        timeout = setTimeout(() => {
          timeoutExpired = true;
          controller.abort();
          resolve({ kind: 'timeout' });
        }, timeoutMs);
      });

      const outcome = await Promise.race([fetchOutcome, timeoutOutcome]);
      if (timeout !== undefined) clearTimeout(timeout);

      if (outcome.kind === 'timeout' || timeoutExpired) {
        return { status: 'failed', reason: 'timeout' };
      }
      if (outcome.kind === 'network-error') {
        return { status: 'failed', reason: 'network' };
      }
      if (outcome.response.status < 200 || outcome.response.status >= 300) {
        return {
          status: 'failed',
          reason: 'provider',
          httpStatus: outcome.response.status,
        };
      }
      return { status: 'accepted', httpStatus: outcome.response.status };
    },
  };
}

export async function capturePollAnalytics(
  adapter: AnalyticsAdapter | undefined,
  event: PollAnalyticsEvent,
): Promise<AnalyticsDeliveryResult> {
  if (!adapter) return { status: 'disabled' };
  try {
    return await adapter.capture(event);
  } catch {
    return { status: 'failed', reason: 'unexpected' };
  }
}

function analyticsProperties(
  properties: Record<string, AnalyticsProperty>,
): Record<string, AnalyticsProperty> {
  return Object.fromEntries(
    Object.entries(properties).filter(([key]) => !RESERVED_PROPERTY_KEYS.has(key)),
  );
}

function postHogEndpoint(host: unknown): string | null {
  const normalized = normalizeString(host)?.replace(/\/+$/, '');
  if (!normalized) return null;
  try {
    const url = new URL(normalized);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.href.replace(/\/+$/, '')}${CAPTURE_PATH}`;
  } catch {
    return null;
  }
}

function normalizeString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
