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

  it('unconditionally stamps event identities from the authorized run binding', () => {
    const state: RunState = {
      runId: 'run-authorized',
      runnerId: 'runner-authorized',
      projectId: 'project-authorized',
      cancelRequested: false,
      lastSequence: 0,
      events: [],
    };
    ingestEvents(state, [
      {
        protocolVersion: 1,
        eventId: 'evt-attacker-identities',
        type: 'checkpoint',
        projectId: 'project-attacker',
        runId: 'run-attacker',
        runnerId: 'runner-attacker',
        occurredAt: '2026-01-01T00:00:00Z',
        traceId: 'trace-1',
        payload: {},
      },
      {
        protocolVersion: 1,
        eventId: 'evt-omitted-identities',
        type: 'checkpoint',
        occurredAt: '2026-01-01T00:00:01Z',
        traceId: 'trace-2',
        payload: {},
      } as Parameters<typeof ingestEvents>[1][number],
    ]);

    expect(state.events).toHaveLength(2);
    for (const event of state.events) {
      expect(event.projectId).toBe('project-authorized');
      expect(event.runId).toBe('run-authorized');
      expect(event.runnerId).toBe('runner-authorized');
    }
  });
});
