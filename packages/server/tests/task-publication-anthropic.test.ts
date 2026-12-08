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

function setup(respond: (request: TaskPublicationReviewRequest) => Response, remaining = 50_000_000) {
  const calls: { url: string; init: RequestInit }[] = [];
  const recorded: { occurredAt: number; microUsd: number; reference: string | null }[] = [];
  const budget: AnthropicReviewBudget = {
    remainingMicroUsd: vi.fn(async () => remaining),
    record: vi.fn(async (spend) => { recorded.push(spend); }),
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
    calls, recorded, budget,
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
    expect(test.recorded).toEqual([{ occurredAt: 1_000, microUsd: cost, reference: 'msg_01' }]);
  });

  it('sends the instructions, the schema and the snapshot, with the key only in its header', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request) }] })));
    const { request } = await test.run();
    expect(test.calls).toHaveLength(1);
    const { url, init } = test.calls[0]!;
    expect(url).toContain('/v1/messages');
    const headers = new Headers(init.headers);
    // The SDK sends the key in its auth header (x-api-key or authorization, by SDK version), never in the body.
    expect(`${headers.get('x-api-key') ?? ''} ${headers.get('authorization') ?? ''}`).toContain('test-key');
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: 'claude-opus-5-5', max_tokens: 16_000, fallbacks: 'default', thinking: { type: 'adaptive' },
      system: TASK_PUBLICATION_REVIEW_INSTRUCTIONS,
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(body.output_config.format.schema.properties.snapshotHash.enum).toEqual([request.snapshotHash]);
    expect(JSON.stringify(body)).not.toContain('test-key');
  });

  it('makes no provider call when the monthly budget cannot cover the worst case', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request) }] })), 100_000);
    const { result, onRunning } = await test.run();
    expect(result).toMatchObject({ status: 'FAILED', reason: 'monthly_budget' });
    expect(test.calls).toHaveLength(0);
    expect(onRunning).not.toHaveBeenCalled();
    expect(test.recorded).toEqual([]);
  });

  it('reports a refusal as declined and still records the spend', async () => {
    const test = setup(() => json(200, message({ stop_reason: 'refusal', content: [] })));
    const { result } = await test.run();
    expect(result).toMatchObject({ status: 'FAILED', reason: 'declined' });
    expect(test.recorded).toHaveLength(1);
  });

  it('reports a cut-off answer as incomplete', async () => {
    const test = setup(() => json(200, message({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"requestId"' }] })));
    expect((await test.run()).result).toMatchObject({ status: 'FAILED', reason: 'incomplete' });
  });

  it('rejects an answer bound to another snapshot', async () => {
    const test = setup((request) => json(200, message({ content: [{ type: 'text', text: verdict(request, { snapshotHash: 'other' }) }] })));
    expect((await test.run()).result).toMatchObject({ status: 'FAILED', reason: 'invalid_output' });
  });

  it('reports a provider error status without recording spend', async () => {
    const test = setup(() => json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }));
    const { result } = await test.run();
    expect(result).toMatchObject({ status: 'FAILED', reason: 'provider', httpStatus: 400 });
    expect(test.recorded).toEqual([]);
  });
});

describe('publication review configuration', () => {
  const pool = {} as never;
  it('stays off unless the provider is asked for', () => {
    expect(anthropicPublicationReviewFromEnv({}, pool)).toBeNull();
  });
  it('refuses to start without a key or with an unpriced model', () => {
    expect(() => anthropicPublicationReviewFromEnv({ TANDUNA_PUBLICATION_REVIEW_PROVIDER: 'anthropic' }, pool)).toThrow(/ANTHROPIC_REVIEW_API_KEY/);
    expect(() => anthropicPublicationReviewFromEnv({ TANDUNA_PUBLICATION_REVIEW_PROVIDER: 'anthropic', ANTHROPIC_REVIEW_API_KEY: 'k', TANDUNA_PUBLICATION_REVIEW_MODEL: 'unknown' }, pool)).toThrow(/No price/);
  });
  it('builds the adapter with the default model and a recovery window longer than its timeout', () => {
    const configured = anthropicPublicationReviewFromEnv({ TANDUNA_PUBLICATION_REVIEW_PROVIDER: 'anthropic', ANTHROPIC_REVIEW_API_KEY: 'k' }, pool);
    expect(configured?.adapter.mode).toBe('anthropic');
    expect(configured?.recovery).toEqual({ timeoutMs: 120_000, graceMs: 10_000 });
  });
  it('counts spend from the first instant of the UTC month', () => {
    expect(utcMonthStart(Date.UTC(2026, 11, 8, 14, 30))).toBe(Date.UTC(2026, 11, 1));
  });
});
