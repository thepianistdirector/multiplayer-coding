import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import { EVENT_LIMITS, ingestEvents, readEventBatch, type RunState } from '../src/events.ts';
import type { EventEnvelope } from '../src/types.ts';
import { issueTestLease, pairTestRunner, testCtx } from './helpers.ts';

function state(runId = 'run-1'): RunState {
  return {
    runId,
    runnerId: 'runner-1',
    projectId: 'project-1',
    cancelRequested: false,
    lastSequence: 0,
    events: [],
  };
}
function event(eventId = 'evt-1', payload: unknown = {}): EventEnvelope {
  return {
    protocolVersion: 1,
    eventId,
    type: 'checkpoint',
    projectId: 'untrusted-project',
    occurredAt: '2026-01-01T00:00:00Z',
    traceId: 't1',
    payload,
    sequence: 1,
  };
}
function streamRequest(bytes: Uint8Array, headers: Record<string, string> = {}): Request {
  let offset = 0;
  return new Request('http://edge/v1/runs/run-1/events', {
    method: 'POST',
    headers,
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset === bytes.length) {
          controller.close();
          return;
        }
        const end = Math.min(offset + 4096, bytes.length);
        controller.enqueue(bytes.slice(offset, end));
        offset = end;
      },
    }),
    duplex: 'half',
  } as RequestInit);
}
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe('event resource boundaries', () => {
  it.each([{}, { 'content-length': '1' }])(
    'limits actual streamed bytes with headers %j',
    async (headers) => {
      await expect(
        readEventBatch(
          streamRequest(
            encode({ events: [], padding: 'a'.repeat(EVENT_LIMITS.requestBytes) }),
            headers,
          ),
        ),
      ).rejects.toMatchObject({ status: 413, code: 'EVENT_LIMIT' });
    },
  );

  it('accepts a bounded chunked batch and rejects malformed top-level values', async () => {
    await expect(readEventBatch(streamRequest(encode({ events: [event()] })))).resolves.toEqual([
      event(),
    ]);
    for (const value of [null, [], 'events']) {
      await expect(readEventBatch(streamRequest(encode(value)))).rejects.toMatchObject({
        status: 400,
      });
    }
  });

  it('rejects oversized, deep, malformed, and credential-bearing batches atomically', () => {
    let deep: unknown = {};
    for (let i = 0; i < EVENT_LIMITS.depth + 1; i++) deep = { child: deep };
    const invalidBatches = [
      null,
      {},
      [null],
      [event(), { ...event('bad'), type: 2 }],
      [event(), event('bad', deep)],
      [event(), event('bad', { nested: { password: 'secret' } })],
      [event(), event('bad', 'a'.repeat(EVENT_LIMITS.eventBytes))],
      Array.from({ length: EVENT_LIMITS.batchEvents + 1 }, (_, i) => event(`e${i}`)),
      [event(), { ...event('bad'), sequence: -1 }],
      [event(), { ...event('bad'), protocolVersion: 2 }],
      [
        event(),
        event(
          'bad',
          Array.from({ length: EVENT_LIMITS.nodes + 1 }, () => 0),
        ),
      ],
    ];
    for (const batch of invalidBatches) {
      const run = state();
      expect(() => ingestEvents(run, batch)).toThrow();
      expect(run.events).toEqual([]);
      expect(run.lastSequence).toBe(0);
    }
  });

  it('caps cumulative run events while acknowledging duplicate retries at capacity', () => {
    const run = state();
    for (let offset = 0; offset < EVENT_LIMITS.runEvents; offset += EVENT_LIMITS.batchEvents) {
      ingestEvents(
        run,
        Array.from({ length: EVENT_LIMITS.batchEvents }, (_, i) => event(`e${offset + i}`)),
      );
    }
    expect(() => ingestEvents(run, [event('overflow')])).toThrow(/capacity/);
    expect(ingestEvents(run, [event('e0'), event('e0')])).toEqual({ acked: ['e0'] });
    expect(run.events).toHaveLength(EVENT_LIMITS.runEvents);
  });

  it('caps retained run bytes across small requests', () => {
    const run = state();
    const payload = 'x'.repeat(12 * 1024);
    let rejected = false;
    for (let i = 0; i < 400; i++) {
      const count = run.events.length;
      try {
        ingestEvents(run, [event(`e${i}`, payload)]);
      } catch {
        expect(run.events).toHaveLength(count);
        rejected = true;
        break;
      }
    }
    expect(rejected).toBe(true);
    expect(run.events.length).toBeLessThan(EVENT_LIMITS.runEvents);
    expect(ingestEvents(run, [run.events[0]!]).acked).toEqual(['e0']);
  });

  it('caps global retained event count across separately bounded runs', () => {
    const runs = new Map<string, RunState>();
    for (let r = 0; r < EVENT_LIMITS.globalEvents / EVENT_LIMITS.runEvents; r++) {
      const run = state(`r${r}`);
      runs.set(run.runId, run);
      for (let offset = 0; offset < EVENT_LIMITS.runEvents; offset += EVENT_LIMITS.batchEvents) {
        ingestEvents(
          run,
          Array.from({ length: EVENT_LIMITS.batchEvents }, (_, i) => event(`e${offset + i}`)),
          runs,
        );
      }
    }
    const extra = state('extra');
    expect(() => ingestEvents(extra, [event()], runs)).toThrow(/capacity/);
    expect(extra.events).toEqual([]);
    expect(ingestEvents(runs.get('r0')!, [event('e0')], runs).acked).toEqual(['e0']);
  });

  it('caps global retained bytes before per-run event or global event limits', () => {
    const runs = new Map<string, RunState>();
    let rejected = false;
    for (let r = 0; r < 12 && !rejected; r++) {
      const run = state(`r${r}`);
      runs.set(run.runId, run);
      for (let i = 0; i < 300; i++) {
        try {
          ingestEvents(run, [event(`e${i}`, 'x'.repeat(12 * 1024))], runs);
        } catch {
          rejected = true;
          expect(run.events.length).toBeLessThan(300);
          break;
        }
      }
    }
    expect(rejected).toBe(true);
    expect(runs.size).toBeGreaterThan(8);
  });

  it('caps run count without evicting retained events', () => {
    const runs = new Map<string, RunState>();
    for (let i = 0; i < EVENT_LIMITS.runs; i++) {
      const run = state(`r${i}`);
      ingestEvents(run, [event()], runs);
      runs.set(run.runId, run);
    }
    expect(() => ingestEvents(state('overflow'), [event()], runs)).toThrow(/capacity/);
    expect(runs.size).toBe(EVENT_LIMITS.runs);
    expect(ingestEvents(runs.get('r0')!, [event()], runs).acked).toEqual(['evt-1']);
  });

  it('enforces stream and shape limits after run authorization with no retention or acknowledgement', async () => {
    const ctx = testCtx();
    const { pairBody } = await pairTestRunner(ctx, 'owner');
    await issueTestLease(ctx, {
      runnerId: pairBody.runnerId,
      runnerToken: pairBody.runnerToken,
      runId: 'run-1',
    });
    const headers = { authorization: `Bearer ${pairBody.runnerToken}`, 'content-length': '1' };
    const oversized = encode({ events: [], padding: 'x'.repeat(EVENT_LIMITS.requestBytes) });
    const unauthorized = await handleApi(streamRequest(oversized), ctx);
    expect(unauthorized.status).toBe(401);
    for (const [bytes, status] of [
      [oversized, 413],
      [encode({ events: [event(), null] }), 400],
    ] as const) {
      const response = await handleApi(streamRequest(bytes, headers), ctx);
      expect(response.status).toBe(status);
      expect(await response.json()).not.toHaveProperty('acked');
      expect(ctx.runs.size).toBe(0);
    }
    const valid = await handleApi(streamRequest(encode({ events: [event()] }), headers), ctx);
    expect(valid.status).toBe(200);
    expect(ctx.runs.get('run-1')!.events).toHaveLength(1);
  });
});
