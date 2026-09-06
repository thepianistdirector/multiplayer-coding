import { newUuidV4 } from './crypto.ts';
import type { EventEnvelope } from './types.ts';

// In-memory transport budgets, not entitlement or execution limits. Rejection
// preserves retained events and lets the runner keep unacknowledged data locally.
export const EVENT_LIMITS = {
  requestBytes: 256 * 1024,
  eventBytes: 16 * 1024,
  batchEvents: 128,
  depth: 16,
  nodes: 4096,
  runEvents: 4096,
  runBytes: 4 * 1024 * 1024,
  globalEvents: 65536,
  globalBytes: 32 * 1024 * 1024,
  runs: 1024,
} as const;
const encoder = new TextEncoder();

const FORBIDDEN = [
  'chatgpt_cookie',
  'chatgpt_cookies',
  'codex_token',
  'codex_api_key',
  'ssh_key',
  'ssh_private_key',
  'github_token',
  'github_pat',
  'github_credentials',
  'provider_token',
  'api_key',
  'password',
];

export class EventError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'EventError';
  }
}

function invalid(message = 'invalid event batch'): never {
  throw new EventError(message, 400, 'INVALID_INPUT');
}

function capacity(): never {
  throw new EventError('event capacity exceeded', 413, 'EVENT_LIMIT');
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function assertOutboundSafe(value: unknown): void {
  const pending = [{ value, depth: 0 }];
  let nodes = 0;
  while (pending.length) {
    const current = pending.pop()!;
    if (++nodes > EVENT_LIMITS.nodes || current.depth > EVENT_LIMITS.depth) capacity();
    if (current.value && typeof current.value === 'object') {
      const entries = Object.entries(current.value);
      if (entries.length + pending.length > EVENT_LIMITS.nodes) capacity();
      for (const [key, child] of entries) {
        if (FORBIDDEN.includes(key.toLowerCase())) {
          throw new EventError(
            'outbound payload contains a forbidden credential field',
            400,
            'FORBIDDEN_FIELD',
          );
        }
        pending.push({ value: child, depth: current.depth + 1 });
      }
    }
  }
}

/** Read actual streamed bytes; Content-Length is neither required nor trusted. */
export async function readEventBatch(request: Request): Promise<unknown> {
  if (!request.body) invalid();
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > EVENT_LIMITS.requestBytes) {
        // Cancellation must not let an uncooperative sender hold the rejection open.
        void reader.cancel().catch(() => undefined);
        capacity();
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    const body: unknown = JSON.parse(text);
    if (!object(body)) invalid();
    return body.events;
  } catch (error) {
    if (error instanceof EventError) throw error;
    invalid();
  } finally {
    reader.releaseLock();
  }
}

function boundedText(value: unknown, limit: number): value is string;
function boundedText(value: unknown, limit: number, optional: true): value is string | undefined;
function boundedText(value: unknown, limit: number, optional = false): boolean {
  return (
    (optional && value === undefined) ||
    (typeof value === 'string' && value.length <= limit && (optional || value.length > 0))
  );
}

function eventBytes(event: EventEnvelope): number {
  return encoder.encode(JSON.stringify(event)).byteLength;
}

export function normalizeBatch(
  events: unknown,
  context: { runId: string; runnerId: string; projectId: string },
): EventEnvelope[] {
  if (!Array.isArray(events)) invalid();
  if (events.length > EVENT_LIMITS.batchEvents) capacity();
  const seen = new Set<string>();
  const out: EventEnvelope[] = [];
  let bytes = 0;
  for (const event of events) {
    if (
      !object(event) ||
      event.protocolVersion !== 1 ||
      !boundedText(event.eventId, 256, true) ||
      !boundedText(event.traceId, 256, true) ||
      !boundedText(event.type, 128) ||
      !boundedText(event.occurredAt, 64) ||
      !Object.hasOwn(event, 'payload') ||
      (event.sequence !== undefined &&
        (!Number.isSafeInteger(event.sequence) || (event.sequence as number) < 0))
    )
      invalid();
    assertOutboundSafe(event);
    const size = encoder.encode(JSON.stringify(event)).byteLength;
    if (size > EVENT_LIMITS.eventBytes) capacity();
    bytes += size;
    if (bytes > EVENT_LIMITS.requestBytes) capacity();
    const next: EventEnvelope = {
      protocolVersion: event.protocolVersion,
      eventId: event.eventId || newUuidV4(),
      type: event.type,
      projectId: context.projectId,
      runId: context.runId,
      runnerId: context.runnerId,
      occurredAt: event.occurredAt,
      traceId: event.traceId || newUuidV4(),
      payload: event.payload,
    };
    if (event.sequence !== undefined) next.sequence = event.sequence as number;
    if (eventBytes(next) > EVENT_LIMITS.eventBytes) capacity();
    if (!seen.has(next.eventId)) {
      seen.add(next.eventId);
      out.push(next);
    }
  }
  return out;
}

export interface RunState {
  runId: string;
  runnerId: string;
  projectId: string;
  cancelRequested: boolean;
  lastSequence: number;
  events: EventEnvelope[];
}

interface RetainedIndex {
  ids: Set<string>;
  bytes: number;
  count: number;
}

// Internal indexes do not become event payloads or serialized API state.
const indexes = new WeakMap<RunState, RetainedIndex>();
function retained(state: RunState): RetainedIndex {
  let index = indexes.get(state);
  if (!index || index.count !== state.events.length) {
    index = {
      ids: new Set(state.events.map((event) => event.eventId)),
      bytes: state.events.reduce((sum, event) => sum + eventBytes(event), 0),
      count: state.events.length,
    };
    indexes.set(state, index);
  }
  return index;
}

export function ingestEvents(
  state: RunState,
  events: unknown,
  runs?: ReadonlyMap<string, RunState>,
): { acked: string[] } {
  const normalized = normalizeBatch(events, state);
  const index = retained(state);
  const additions = normalized.filter((event) => !index.ids.has(event.eventId));
  const bytes = additions.reduce((sum, event) => sum + eventBytes(event), 0);
  if (
    index.count + additions.length > EVENT_LIMITS.runEvents ||
    index.bytes + bytes > EVENT_LIMITS.runBytes
  )
    capacity();
  if (runs) {
    if (!runs.has(state.runId) && runs.size >= EVENT_LIMITS.runs) capacity();
    let totalBytes = bytes;
    let totalEvents = additions.length;
    for (const run of runs.values()) {
      const current = retained(run);
      totalBytes += current.bytes;
      totalEvents += current.count;
    }
    if (totalBytes > EVENT_LIMITS.globalBytes || totalEvents > EVENT_LIMITS.globalEvents)
      capacity();
  }
  // Validate the entire batch and both budgets before changing any run state.
  for (const event of additions) {
    state.events.push(event);
    index.ids.add(event.eventId);
    if (event.sequence !== undefined && event.sequence > state.lastSequence) {
      state.lastSequence = event.sequence;
    }
  }
  index.bytes += bytes;
  index.count += additions.length;
  return { acked: normalized.map((event) => event.eventId) };
}
