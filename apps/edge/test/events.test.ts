import { describe, expect, it } from 'vitest';
import { assertOutboundSafe, ingestEvents, type RunState } from '../src/events.ts';

describe('events', () => {
  it('rejects provider credentials in payloads', () => {
    expect(() => assertOutboundSafe({ codex_token: 'sk-secret' })).toThrowError(/forbidden/i);
  });

  it('ingests a batch and de-duplicates by eventId', () => {
    const state: RunState = {
      runId: 'run-1',
      runnerId: 'runner-1',
      projectId: 'project-1',
      cancelRequested: false,
      lastSequence: 0,
      events: [],
    };
    const event = {
      protocolVersion: 1,
      eventId: 'evt-1',
      type: 'checkpoint',
      projectId: 'project-1',
      occurredAt: '2026-01-01T00:00:00Z',
      traceId: 't1',
      payload: { summary: 'ok' },
      sequence: 4,
    };
    ingestEvents(state, [event, event]);
    expect(state.events).toHaveLength(1);
    expect(state.lastSequence).toBe(4);
  });
});
