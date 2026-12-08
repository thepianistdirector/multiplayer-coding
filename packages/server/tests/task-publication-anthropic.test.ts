import { describe, expect, it, vi } from 'vitest';
import {
  createAnthropicTaskReviewAdapter,
  estimateAnthropicReviewCostMicroUsd,
  type AnthropicReviewBudget,
} from '../src/task-publication-anthropic.js';
import {
  createTaskPublicationReviewRequest,
  TASK_PUBLICATION_REVIEW_INSTRUCTIONS,
  TASK_PUBLICATION_REVIEW_SCOPE,
  type TaskPublicationReviewRequest,
  type TaskPublicationSnapshotV1,
} from '../src/task-publication-review.js';
import { anthropicPublicationReviewFromEnv } from '../src/pg/anthropic-publication-review.js';
import { utcMonthStart } from '../src/pg/provider-spend.js';

const pricing = { inputPerMTok: 4, outputPerMTok: 20, cacheReadPerMTok: 0.2, cacheWritePerMTok: 5 };

function snapshot(): TaskPublicationSnapshotV1 {
  const fields = {
    title: 'Explain membership', goal: 'Explain how a person joins', body: 'Add the approved help copy.',
    acceptanceCriteria: ['Copy describes joining'], repositoryId: null, baseSha: null,
    allowedPaths: ['apps/web/help'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
    networkPolicy: 'none' as const, secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'draft_pull_request',
  };
  return {
    schemaVersion: 1, projectId: 'project-1',
    approval: { proposalId: 'poll-1', proposalRevision: 2, optionKey: 'help', title: 'Improve help', body: 'Document joining.' },
    tasks: [{ taskId: 'task-1', revisionId: 'revision-1', revision: 1, fields, modelRequirement: null, dependsOnTaskIds: [] }],
  };
}

function verdict(request: TaskPublicationReviewRequest, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    requestId: request.requestId, snapshotHash: request.snapshotHash, scope: TASK_PUBLICATION_REVIEW_SCOPE,
    verdict: 'PASSED', reviewedTaskIds: ['task-1'], summary: 'Clear and scoped.',
    limitations: ['Textual review only.'], findings: [], ...overrides,
  });
}

function message(body: Record<string, unknown>) {
  return {
    id: 'msg_01', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn',
    usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    ...body,
  };
}

function setup(respond: (request: TaskPublicationReviewRequest) => Response | Promise<Response>, room = true) {
  const calls: { url: string; init: RequestInit }[] = [];
  const reserved: number[] = [];
  const settled: { id: string; microUsd: number; reference: string | null }[] = [];
  const budget: AnthropicReviewBudget = {
    reserve: vi.fn(async (_now: number, microUsd: number) => { reserved.push(microUsd); return room ? 'spend_1' : null; }),
    settle: vi.fn(async (id: string, microUsd: number, reference: string | null) => { settled.push({ id, microUsd, reference }); }),
  };
  let request!: TaskPublicationReviewRequest;
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return respond(request);
  }) as unknown as typeof globalThis.fetch;
  const adapter = createAnthropicTaskReviewAdapter({
    apiKey: 'test-key', model: 'claude-opus-5-5', effort: 'medium', maxOutputTokens: 16_000,
    pricing, budget, fetch, now: () => 1_000, timeoutMs: 5_000,
  });
  return {
    calls, reserved, settled, budget,
    async run(onRunning = vi.fn(async () => {})) {
      request = await createTaskPublicationReviewRequest('review-1', snapshot());
      return { result: await adapter.review(request, { onRunning }), onRunning, request };
    },
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('Anthropic publication review adapter', () => {
  it('returns the verdict with fixture evidence and records its estimated cost', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: verdict(request) }] })));
    const { result, onRunning } = await test.run();
    expect(onRunning).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: 'PASSED', summary: 'Clear and scoped.', findings: [] });
    if (result.status !== 'PASSED') throw new Error('expected PASSED');
    const cost = estimateAnthropicReviewCostMicroUsd({ inputTokens: 1000, outputTokens: 500, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 }, pricing);
    expect(cost).toBe(14_000);
    expect(result.evidence).toMatchObject({
      kind: 'fixture', source: 'anthropic_messages', responseId: 'msg_01', requestedModel: 'claude-opus-5-5',
      model: 'claude-opus-5-5', requestedEffort: 'medium', estimatedCostMicroUsd: cost,
    });
    expect(test.reserved).toHaveLength(1);
    expect(test.reserved[0]).toBeGreaterThan(cost);
    expect(test.settled).toEqual([{ id: 'spend_1', microUsd: cost, reference: 'msg_01' }]);
  });

  it('sends the instructions, the schema and the snapshot, with the key only in its header', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request) }] })));
    const { request } = await test.run();
    expect(test.calls).toHaveLength(1);
    const { url, init } = test.calls[0]!;
    expect(url.startsWith('https://api.anthropic.com/v1/messages')).toBe(true);
    const headers = new Headers(init.headers);
    // The SDK sends the key in its auth header (x-api-key or authorization, by SDK version), never in the body.
    expect(`${headers.get('x-api-key') ?? ''} ${headers.get('authorization') ?? ''}`).toContain('test-key');
    expect(headers.get('anthropic-beta')).toBeNull();
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: 'claude-opus-5-5', max_tokens: 16_000, thinking: { type: 'adaptive' },
      system: TASK_PUBLICATION_REVIEW_INSTRUCTIONS,
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(body.output_config.format.schema.properties.snapshotHash.enum).toEqual([request.snapshotHash]);
    expect(JSON.stringify(body)).not.toContain('test-key');
    expect('fallbacks' in body).toBe(false);
    // The reservation covers the whole body (schema included) byte for byte, plus every output token.
    expect(test.reserved[0]).toBeGreaterThanOrEqual(Math.ceil((new TextEncoder().encode(String(init.body)).length + 4_096) * 5) + 16_000 * 20);
  });

  it('ignores ANTHROPIC_BASE_URL: the key and the verdict only travel to the first-party API', async () => {
    const previous = process.env.ANTHROPIC_BASE_URL;
    process.env.ANTHROPIC_BASE_URL = 'https://proxy.invalid';
    try {
      const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request) }] })));
      await test.run();
      expect(test.calls[0]!.url.startsWith('https://api.anthropic.com/')).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.ANTHROPIC_BASE_URL;
      else process.env.ANTHROPIC_BASE_URL = previous;
    }
  });

  it('dispatches once on a lost connection and keeps the worst case reserved', async () => {
    const test = setup(() => { throw new TypeError('socket hang up'); });
    const { result } = await test.run();
    expect(result).toMatchObject({ status: 'FAILED', reason: 'network' });
    expect(test.calls).toHaveLength(1);
    expect(test.settled).toEqual([]);
  });

  it('dispatches once on a server error and releases the reservation, since error responses are not billed', async () => {
    const test = setup(() => json(529, { type: 'error', error: { type: 'overloaded_error', message: 'busy' } }));
    const { result } = await test.run();
    expect(result).toMatchObject({ status: 'FAILED', reason: 'provider', httpStatus: 529 });
    expect(test.calls).toHaveLength(1);
    expect(test.settled).toEqual([{ id: 'spend_1', microUsd: 0, reference: null }]);
  });

  it('makes no provider call when the monthly budget cannot cover the worst case', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request) }] })), false);
    const { result } = await test.run();
    expect(result).toMatchObject({ status: 'FAILED', reason: 'monthly_budget' });
    expect(test.calls).toHaveLength(0);
    expect(test.settled).toEqual([]);
  });

  it('reserves after the attempt is recorded as running, so nothing is reserved for an attempt that never starts', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request) }] })));
    const order: string[] = [];
    vi.mocked(test.budget.reserve).mockImplementationOnce(async () => { order.push('reserve'); return 'spend_1'; });
    await test.run(vi.fn(async () => { order.push('running'); }));
    expect(order).toEqual(['running', 'reserve']);

    const failing = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request) }] })));
    const { result } = await failing.run(vi.fn(async () => { throw new Error('store down'); }));
    expect(result).toMatchObject({ status: 'FAILED', reason: 'lifecycle' });
    expect(failing.reserved).toEqual([]);
    expect(failing.calls).toHaveLength(0);
  });

  it('reserves again when the reservation returns in the next UTC month', async () => {
    const reserved: number[] = [];
    const settled: { id: string; microUsd: number }[] = [];
    let clock = Date.UTC(2026, 11, 31, 23, 59, 59, 900);
    const budget: AnthropicReviewBudget = {
      reserve: vi.fn(async (at: number) => {
        reserved.push(at);
        const id = `spend_${reserved.length}`;
        clock = Date.UTC(2027, 0, 1, 0, 0, 0, 100); // the lock wait crosses midnight
        return id;
      }),
      settle: vi.fn(async (id: string, microUsd: number) => { settled.push({ id, microUsd }); }),
    };
    let request!: TaskPublicationReviewRequest;
    const fetch = vi.fn(async () => json(200, message({ content: [{ type: 'text', text: verdict(request) }] }))) as unknown as typeof globalThis.fetch;
    const adapter = createAnthropicTaskReviewAdapter({
      apiKey: 'test-key', model: 'claude-opus-5-5', effort: 'medium', maxOutputTokens: 16_000,
      pricing, budget, fetch, now: () => clock, timeoutMs: 5_000,
    });
    request = await createTaskPublicationReviewRequest('review-1', snapshot());
    const result = await adapter.review(request, { onRunning: async () => {} });
    expect(result).toMatchObject({ status: 'PASSED' });
    expect(reserved).toEqual([Date.UTC(2026, 11, 31, 23, 59, 59, 900), Date.UTC(2027, 0, 1, 0, 0, 0, 100)]);
    expect(settled[0]).toEqual({ id: 'spend_1', microUsd: 0 });
    expect(settled[1]?.id).toBe('spend_2');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('reports a refusal as declined and settles what it cost', async () => {
    const test = setup(() => json(200, message({ stop_reason: 'refusal', content: [] })));
    const { result } = await test.run();
    expect(result).toMatchObject({ status: 'FAILED', reason: 'declined' });
    expect(test.settled).toEqual([{ id: 'spend_1', microUsd: 14_000, reference: 'msg_01' }]);
  });

  it('reports a cut-off answer as incomplete', async () => {
    const test = setup(() => json(200, message({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"requestId"' }] })));
    expect((await test.run()).result).toMatchObject({ status: 'FAILED', reason: 'incomplete' });
  });

  it('rejects an answer bound to another snapshot', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request, { snapshotHash: 'other' }) }] })));
    expect((await test.run()).result).toMatchObject({ status: 'FAILED', reason: 'invalid_output' });
  });

});

describe('publication review configuration', () => {
  const pool = {} as never;
  it('stays off unless the provider is asked for', () => {
    expect(anthropicPublicationReviewFromEnv({}, pool)).toBeNull();
  });
  it('refuses a cap above USD 50 and a model priced only through the prototype', () => {
    const base = { TANDUNA_PUBLICATION_REVIEW_PROVIDER: 'anthropic', ANTHROPIC_REVIEW_API_KEY: 'k' };
    expect(() => anthropicPublicationReviewFromEnv({ ...base, TANDUNA_PUBLICATION_REVIEW_MONTHLY_CAP_USD: '51' }, pool)).toThrow(/at most 50/);
    expect(() => anthropicPublicationReviewFromEnv({ ...base, TANDUNA_PUBLICATION_REVIEW_MODEL: 'toString' }, pool)).toThrow(/No price/);
  });
  it('refuses to start without a key or with an unpriced model', () => {
    expect(() => anthropicPublicationReviewFromEnv({ TANDUNA_PUBLICATION_REVIEW_PROVIDER: 'anthropic' }, pool)).toThrow(/ANTHROPIC_REVIEW_API_KEY/);
    expect(() => anthropicPublicationReviewFromEnv({ TANDUNA_PUBLICATION_REVIEW_PROVIDER: 'anthropic', ANTHROPIC_REVIEW_API_KEY: 'k', TANDUNA_PUBLICATION_REVIEW_MODEL: 'unknown' }, pool)).toThrow(/No price/);
  });
  it('builds the adapter with the default model and a recovery window longer than its timeout', () => {
    const configured = anthropicPublicationReviewFromEnv({ TANDUNA_PUBLICATION_REVIEW_PROVIDER: 'anthropic', ANTHROPIC_REVIEW_API_KEY: 'k' }, pool);
    expect(configured?.adapter.mode).toBe('anthropic');
    expect(configured?.recovery).toEqual({ timeoutMs: 180_000, graceMs: 10_000 });
  });
  it('counts spend from the first instant of the UTC month', () => {
    expect(utcMonthStart(Date.UTC(2026, 11, 8, 14, 30))).toBe(Date.UTC(2026, 11, 1));
  });
});
