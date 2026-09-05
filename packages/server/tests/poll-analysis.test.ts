import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPollAnalysisAdapter,
  type PollAnalysisAdapterOptions,
  type PollAnalysisFetch,
  type PollAnalysisRequest,
} from '../src/poll-analysis.js';

const at = Date.UTC(2026, 8, 4, 18);
const request = (): PollAnalysisRequest => ({
  title: 'Which collaboration feature first?',
  body: 'Choose a first useful release.',
  context: 'Two developers, one existing web application.',
  options: [
    {
      key: 'shared',
      label: 'Shared editing',
      explanation: 'Edit together in the same session.',
      estimatedTokens: null,
      risks: ['Existing synchronization needs investigation'],
    },
    {
      key: 'visits',
      label: 'Async visits',
      explanation: 'Visit another saved project.',
      estimatedTokens: null,
      risks: [],
    },
  ],
});
const estimate = {
  min: 12_000,
  max: 24_000,
  basis: 'Existing page plus two new mutations; illustrative fixture.',
};
const analysis = () => ({
  recommendedOptionKey: 'visits',
  conclusion: 'Visits provide a smaller first increment.',
  assumptions: ['The existing project can render saved snapshots.'],
  options: [
    {
      key: 'visits',
      estimatedTokens: estimate,
      estimatedDeveloperMinutes: {
        min: 60,
        max: 180,
        basis: 'Implementation review and manual testing.',
      },
      risks: ['Snapshot behavior still needs confirmation'],
    },
    {
      key: 'shared',
      estimatedTokens: null,
      estimatedDeveloperMinutes: null,
      risks: ['Existing synchronization needs investigation'],
    },
  ],
});
const envelope = (value: unknown = analysis()) => ({
  id: 'resp_local_fixture',
  model: 'local-fixture-model',
  status: 'completed',
  output: [
    {
      type: 'message',
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'output_text', text: JSON.stringify(value) }],
    },
  ],
  usage: { input_tokens: 50, output_tokens: 100, total_tokens: 150 },
});
const options = (
  fetch: PollAnalysisFetch,
  overrides: Partial<Extract<PollAnalysisAdapterOptions, { mode: 'responses' }>> = {},
): PollAnalysisAdapterOptions => ({
  mode: 'responses',
  endpoint: 'http://127.0.0.1:1/responses',
  apiKey: 'local-disposable-fixture',
  model: 'configured-fixture-model',
  maxOutputTokens: 2_000,
  fetch,
  now: () => at,
  ...overrides,
});
const returns = (payload: unknown): PollAnalysisFetch =>
  vi.fn(async () => ({ status: 200, json: async () => payload }));
const servers: Server[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('poll analysis drafts', () => {
  it('is disabled by default and requires an explicit model and output allowance', async () => {
    expect(await createPollAnalysisAdapter().analyze(request())).toEqual({ status: 'disabled' });
    const fetch = returns(envelope());
    for (const override of [{ model: '' }, { maxOutputTokens: 0 }, { endpoint: 'not a URL' }]) {
      expect(await createPollAnalysisAdapter(options(fetch, override)).analyze(request())).toEqual({
        status: 'failed',
        reason: 'configuration',
      });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('preserves original order/content, separates estimates from reported usage, and records real response metadata', async () => {
    const fetch = returns(envelope());
    const source = request();
    const result = await createPollAnalysisAdapter(options(fetch)).analyze(source);
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') throw new Error('Expected draft');
    expect(result.draft.options.map((option) => option.key)).toEqual(['shared', 'visits']);
    expect(result.draft.options[0]).toMatchObject({
      ...source.options[0],
      estimatedDeveloperMinutes: null,
    });
    expect(result.draft.options[1]).toMatchObject({
      label: 'Async visits',
      explanation: source.options[1]!.explanation,
      estimatedTokens: estimate,
      estimatedDeveloperMinutes: { min: 60, max: 180 },
    });
    expect(result.draft.options[1]!.estimatedTokens!.provenance).toContain('resp_local_fixture');
    expect(result.draft.advisory).toMatchObject({
      recommendedOptionKey: 'visits',
      model: 'local-fixture-model',
      source: 'AI-generated poll analysis',
    });
    expect(result.draft.advisory!.explanation).toContain('Assumption: The existing project');
    expect(result.draft.usage).toEqual({ inputTokens: 50, outputTokens: 100, totalTokens: 150 });
    expect(result.draft.generatedAt).toBe(at);
    expect(source.options.every((option) => option.estimatedTokens === null)).toBe(true);
  });

  it('can return no recommendation and unknown usage without inventing zeros', async () => {
    const value = analysis();
    value.recommendedOptionKey = null as unknown as string;
    const payload = { ...envelope(value), usage: null };
    const result = await createPollAnalysisAdapter(options(returns(payload))).analyze(request());
    expect(result).toMatchObject({ status: 'ready', draft: { advisory: null, usage: null } });
  });

  it('rejects ordinary invalid poll input before requesting analysis', async () => {
    const fetch = returns(envelope());
    const invalid = request();
    invalid.options = [invalid.options[0]!, invalid.options[0]!];
    expect(await createPollAnalysisAdapter(options(fetch)).analyze(invalid)).toEqual({
      status: 'failed',
      reason: 'input',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['missing', 'duplicate', 'extra', 'recommendation', 'range', 'fraction', 'basis'])(
    'rejects %s option analysis',
    async (problem) => {
      const value = analysis();
      if (problem === 'missing') value.options.pop();
      if (problem === 'duplicate') value.options[1] = value.options[0]!;
      if (problem === 'extra') value.options[0]!.key = 'unknown';
      if (problem === 'recommendation') value.recommendedOptionKey = 'unknown';
      if (problem === 'range') value.options[0]!.estimatedTokens = { ...estimate, min: 30_000 };
      if (problem === 'fraction') value.options[0]!.estimatedTokens = { ...estimate, min: 0.5 };
      if (problem === 'basis') value.options[0]!.estimatedTokens = { ...estimate, basis: '' };
      expect(
        await createPollAnalysisAdapter(options(returns(envelope(value)))).analyze(request()),
      ).toEqual({ status: 'failed', reason: 'invalid_output' });
    },
  );

  it('accepts an explicit zero estimate and keeps it distinct from unknown', async () => {
    const value = analysis();
    value.options[0]!.estimatedTokens = {
      min: 0,
      max: 0,
      basis: 'No agent inference is needed for this option.',
    };
    const result = await createPollAnalysisAdapter(options(returns(envelope(value)))).analyze(
      request(),
    );
    expect(result).toMatchObject({
      status: 'ready',
      draft: { options: [{ estimatedTokens: null }, { estimatedTokens: { min: 0, max: 0 } }] },
    });
  });

  it.each([
    [{ ...envelope(), status: 'incomplete' }, 'incomplete'],
    [
      {
        ...envelope(),
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'refusal', refusal: 'Unable to analyze.' }],
          },
        ],
      },
      'declined',
    ],
    [
      { ...envelope(), usage: { input_tokens: 50, output_tokens: 100, total_tokens: 999 } },
      'invalid_output',
    ],
  ])('reports a non-usable provider result without a draft', async (payload, reason) => {
    expect(await createPollAnalysisAdapter(options(returns(payload))).analyze(request())).toEqual({
      status: 'failed',
      reason,
    });
  });

  it.each(['incomplete', 'in_progress'])(
    'does not return a usable draft from a %s output message',
    async (status) => {
      const payload = envelope();
      payload.output[0]!.status = status;
      expect(await createPollAnalysisAdapter(options(returns(payload))).analyze(request())).toEqual(
        { status: 'failed', reason: 'incomplete' },
      );
    },
  );

  it('reports malformed response JSON separately from network failure', async () => {
    const fetch: PollAnalysisFetch = async () => ({
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected end');
      },
    });
    expect(await createPollAnalysisAdapter(options(fetch)).analyze(request())).toEqual({
      status: 'failed',
      reason: 'invalid_output',
    });
  });

  it('bounds a stalled response body and aborts the request without automatic retries', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetch: PollAnalysisFetch = vi.fn(async (_url, init) => {
      signal = init.signal;
      return { status: 200, json: () => new Promise(() => {}) };
    });
    const result = createPollAnalysisAdapter(options(fetch, { timeoutMs: 100 })).analyze(request());
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toEqual({ status: 'failed', reason: 'timeout' });
    expect(signal?.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cancels an in-flight request even if the transport ignores abort', async () => {
    const controller = new AbortController();
    const fetch: PollAnalysisFetch = vi.fn(() => new Promise<never>(() => {}));
    const result = createPollAnalysisAdapter(options(fetch)).analyze(request(), controller.signal);
    controller.abort();
    expect(await result).toEqual({ status: 'failed', reason: 'cancelled' });
  });

  it('keeps the submitted options stable while callers edit their own draft', async () => {
    let resolve!: (value: unknown) => void;
    const fetch: PollAnalysisFetch = async () => ({
      status: 200,
      json: () =>
        new Promise((done) => {
          resolve = done;
        }),
    });
    const source = request();
    const pending = createPollAnalysisAdapter(options(fetch)).analyze(source);
    await Promise.resolve();
    source.options[0]!.label = 'Edited while waiting';
    resolve(envelope());
    expect(await pending).toMatchObject({
      status: 'ready',
      draft: { options: [{ label: 'Shared editing' }, { label: 'Async visits' }] },
    });
  });

  it('uses native HTTP with the Responses structured-output shape and reports provider failures', async () => {
    const received: unknown[] = [];
    let status = 200;
    const server = createServer(async (incoming, outgoing) => {
      let body = '';
      for await (const chunk of incoming) body += chunk;
      received.push(JSON.parse(body));
      outgoing.writeHead(status, { 'Content-Type': 'application/json' });
      outgoing.end(
        JSON.stringify(status === 200 ? envelope() : { error: { message: 'Fixture unavailable' } }),
      );
    });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing port');
    const adapter = createPollAnalysisAdapter({
      mode: 'responses',
      endpoint: `http://127.0.0.1:${address.port}/v1/responses`,
      apiKey: 'local-fixture',
      model: 'configured-fixture-model',
      maxOutputTokens: 2_000,
      now: () => at,
    });
    expect(await adapter.analyze(request())).toMatchObject({ status: 'ready' });
    expect(received[0]).toMatchObject({
      model: 'configured-fixture-model',
      store: false,
      max_output_tokens: 2_000,
      text: { format: { type: 'json_schema', strict: true } },
    });
    expect((received[0] as { input: Array<{ content: string }> }).input[1]!.content).toBe(
      JSON.stringify(request()),
    );
    status = 503;
    expect(await adapter.analyze(request())).toEqual({
      status: 'failed',
      reason: 'provider',
      httpStatus: 503,
    });
    expect(received).toHaveLength(2);
  });

  it('classifies an interrupted native response body as a network failure', async () => {
    let calls = 0;
    const server = createServer((_incoming, outgoing) => {
      calls += 1;
      outgoing.writeHead(200, { 'Content-Type': 'application/json' });
      outgoing.flushHeaders();
      outgoing.write('{"id":');
      setTimeout(() => outgoing.destroy(), 25);
    });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing port');
    const adapter = createPollAnalysisAdapter({
      mode: 'responses',
      endpoint: `http://127.0.0.1:${address.port}/v1/responses`,
      apiKey: 'local-fixture',
      model: 'configured-fixture-model',
      maxOutputTokens: 2_000,
    });
    expect(await adapter.analyze(request())).toEqual({ status: 'failed', reason: 'network' });
    expect(calls).toBe(1);
  });
});
