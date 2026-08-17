import { newUuidV4 } from './crypto.ts';
import type { EventEnvelope } from './types.ts';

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

export function assertOutboundSafe(value: unknown): void {
  walk(value);
}

function walk(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      walk(item);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN.includes(key.toLowerCase())) {
        throw new EventError('outbound payload contains a forbidden credential field', 400, 'FORBIDDEN_FIELD');
      }
      walk(child);
    }
  }
}

export function normalizeBatch(
  events: EventEnvelope[],
  context: { runId: string; runnerId: string; projectId: string },
): EventEnvelope[] {
  const seen = new Set<string>();
  const out: EventEnvelope[] = [];
  for (const event of events) {
    assertOutboundSafe(event);
    if (seen.has(event.eventId)) {
      continue;
    }
    seen.add(event.eventId);
    const next: EventEnvelope = {
      protocolVersion: event.protocolVersion,
      eventId: event.eventId || newUuidV4(),
      type: event.type,
      projectId: event.projectId || context.projectId,
      occurredAt: event.occurredAt,
      traceId: event.traceId || newUuidV4(),
      payload: event.payload,
    };
    const runId = event.runId ?? context.runId;
    const runnerId = event.runnerId ?? context.runnerId;
    if (runId) {
      next.runId = runId;
    }
    if (runnerId) {
      next.runnerId = runnerId;
    }
    if (event.sequence !== undefined) {
      next.sequence = event.sequence;
    }
    out.push(next);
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

export function ingestEvents(state: RunState, events: EventEnvelope[]): { acked: string[] } {
  const normalized = normalizeBatch(events, state);
  const acked: string[] = [];
  for (const event of normalized) {
    const existing = state.events.some((item) => item.eventId === event.eventId);
    if (!existing) {
      state.events.push(event);
      if (event.sequence !== undefined && event.sequence > state.lastSequence) {
        state.lastSequence = event.sequence;
      }
    }
    acked.push(event.eventId);
  }
  return { acked };
}
