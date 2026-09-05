import type { PollAdvisoryInput, PollOptionInput, PollTokenEstimate } from '@multiplayer/domain';

export interface PollAnalysisRequest {
  title: string;
  body: string;
  context?: string;
  options: readonly PollOptionInput[];
}

export interface AnalyzedPollOption extends PollOptionInput {
  /** Estimated person-minutes of developer effort, not elapsed calendar time. */
  estimatedDeveloperMinutes: PollTokenEstimate | null;
}

export interface PollAnalysisDraft {
  options: AnalyzedPollOption[];
  advisory: PollAdvisoryInput | null;
  conclusion: string;
  assumptions: string[];
  responseId: string;
  model: string;
  generatedAt: number;
  /** Provider-reported consumption for this analysis, never the option estimates. */
  usage: { inputTokens: number; outputTokens: number; totalTokens: number } | null;
}

export type PollAnalysisResult =
  | { status: 'disabled' }
  | { status: 'ready'; draft: PollAnalysisDraft }
  | {
      status: 'failed';
      reason:
        | 'configuration'
        | 'input'
        | 'network'
        | 'provider'
        | 'timeout'
        | 'cancelled'
        | 'incomplete'
        | 'declined'
        | 'invalid_output';
      httpStatus?: number;
    };

export interface PollAnalysisAdapter {
  mode: 'disabled' | 'responses';
  analyze(request: PollAnalysisRequest, signal?: AbortSignal): Promise<PollAnalysisResult>;
}

export interface PollAnalysisFetchResponse {
  status: number;
  json(): Promise<unknown>;
}

export type PollAnalysisFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<PollAnalysisFetchResponse>;

export type PollAnalysisAdapterOptions =
  | { mode?: 'disabled' }
  | {
      mode: 'responses';
      endpoint: string;
      apiKey: string;
      model: string;
      maxOutputTokens: number;
      timeoutMs?: number;
      fetch?: PollAnalysisFetch;
      now?: () => number;
    };

const INSTRUCTIONS = `Compare the supplied software-project poll options for a human decision.
Recommend an option only when the supplied facts support it; use null when there is insufficient evidence.
Explain tradeoffs and list assumptions. For each original option key, estimate inference tokens and developer person-minutes separately, or return null where no useful estimate is supported. A zero estimate means explicitly no work, not unknown. Use integer ranges and explain their basis. Include material product/delivery risks.
Token estimates describe possible future coding-agent inference. Developer minutes describe total human effort, not calendar duration. Neither is a price, an observed measurement or a budget allocation. Do not invent measured usage, source documents, completed work or votes. Do not rename, omit or add options. Return only the requested structured analysis.`;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function integer(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(text);
}

function validRequest(request: PollAnalysisRequest): boolean {
  if (!object(request) || !text(request.title) || typeof request.body !== 'string') return false;
  if (request.context !== undefined && typeof request.context !== 'string') return false;
  if (!Array.isArray(request.options) || request.options.length < 2) return false;
  const keys = new Set<string>();
  return request.options.every((option) => {
    if (!object(option) || !text(option.key) || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(option.key))
      return false;
    if (
      keys.has(option.key) ||
      !text(option.label) ||
      !text(option.explanation) ||
      !strings(option.risks)
    )
      return false;
    keys.add(option.key);
    if (option.estimatedTokens !== null) {
      const range = object(option.estimatedTokens);
      if (
        !range ||
        !integer(range.min) ||
        !integer(range.max) ||
        range.min > range.max ||
        !text(range.basis) ||
        !text(range.provenance)
      )
        return false;
    }
    return true;
  });
}

function analysisSchema(keys: string[]) {
  const estimate = {
    anyOf: [
      { type: 'null' },
      {
        type: 'object',
        additionalProperties: false,
        properties: {
          min: { type: 'integer', minimum: 0 },
          max: { type: 'integer', minimum: 0 },
          basis: { type: 'string' },
        },
        required: ['min', 'max', 'basis'],
      },
    ],
  };
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      recommendedOptionKey: { anyOf: [{ type: 'string', enum: keys }, { type: 'null' }] },
      conclusion: { type: 'string' },
      assumptions: { type: 'array', items: { type: 'string' } },
      options: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            key: { type: 'string', enum: keys },
            estimatedTokens: estimate,
            estimatedDeveloperMinutes: estimate,
            risks: { type: 'array', items: { type: 'string' } },
          },
          required: ['key', 'estimatedTokens', 'estimatedDeveloperMinutes', 'risks'],
        },
      },
    },
    required: ['recommendedOptionKey', 'conclusion', 'assumptions', 'options'],
  };
}

function parseEstimate(value: unknown, provenance: string): PollTokenEstimate | null {
  if (value === null) return null;
  const range = object(value);
  if (
    !range ||
    !integer(range.min) ||
    !integer(range.max) ||
    range.min > range.max ||
    !text(range.basis)
  ) {
    throw new Error('Invalid estimate');
  }
  return { min: range.min, max: range.max, basis: range.basis.trim(), provenance };
}

function parseDraft(
  payload: unknown,
  request: PollAnalysisRequest,
  generatedAt: number,
): PollAnalysisResult {
  const response = object(payload);
  if (!response) return { status: 'failed', reason: 'invalid_output' };
  if (response.status === 'incomplete') return { status: 'failed', reason: 'incomplete' };
  if (response.status !== 'completed') return { status: 'failed', reason: 'provider' };
  if (!text(response.id) || !text(response.model) || !Array.isArray(response.output))
    return { status: 'failed', reason: 'invalid_output' };
  const messages = response.output.map(object).filter((item) => item?.type === 'message');
  if (messages.length !== 1) return { status: 'failed', reason: 'invalid_output' };
  const message = messages[0]!;
  if (message.status === 'incomplete' || message.status === 'in_progress')
    return { status: 'failed', reason: 'incomplete' };
  if (
    message.status !== 'completed' ||
    message.role !== 'assistant' ||
    !Array.isArray(message.content)
  )
    return { status: 'failed', reason: 'invalid_output' };
  const contents = message.content;
  if (contents.some((item: unknown) => object(item)?.type === 'refusal'))
    return { status: 'failed', reason: 'declined' };
  const output = contents.filter((item: unknown) => object(item)?.type === 'output_text');
  if (output.length !== 1 || !text(object(output[0])?.text))
    return { status: 'failed', reason: 'invalid_output' };
  try {
    const analysis = object(JSON.parse(object(output[0])!.text as string));
    if (
      !analysis ||
      !text(analysis.conclusion) ||
      !strings(analysis.assumptions) ||
      !Array.isArray(analysis.options)
    )
      throw new Error('Invalid analysis');
    const keys = request.options.map((option) => option.key);
    const recommendation = analysis.recommendedOptionKey;
    if (recommendation !== null && (!text(recommendation) || !keys.includes(recommendation)))
      throw new Error('Unknown recommendation');
    if (analysis.options.length !== keys.length) throw new Error('Missing options');
    const byKey = new Map<string, Record<string, unknown>>();
    for (const raw of analysis.options) {
      const option = object(raw);
      if (
        !option ||
        !text(option.key) ||
        !keys.includes(option.key) ||
        byKey.has(option.key) ||
        !strings(option.risks)
      )
        throw new Error('Invalid options');
      byKey.set(option.key, option);
    }
    const provenance = `AI estimate from ${response.model}; response ${response.id}; generated ${new Date(generatedAt).toISOString()}.`;
    const options = request.options.map((original) => {
      const analyzed = byKey.get(original.key)!;
      return {
        key: original.key,
        label: original.label,
        explanation: original.explanation,
        estimatedTokens: parseEstimate(analyzed.estimatedTokens, provenance),
        estimatedDeveloperMinutes: parseEstimate(analyzed.estimatedDeveloperMinutes, provenance),
        risks: [
          ...new Set([
            ...original.risks,
            ...(analyzed.risks as string[]).map((risk) => risk.trim()),
          ]),
        ],
      };
    });
    const rawUsage = object(response.usage);
    let usage: PollAnalysisDraft['usage'] = null;
    if (rawUsage) {
      if (
        !integer(rawUsage.input_tokens) ||
        !integer(rawUsage.output_tokens) ||
        !integer(rawUsage.total_tokens) ||
        rawUsage.input_tokens + rawUsage.output_tokens !== rawUsage.total_tokens
      )
        throw new Error('Invalid usage');
      usage = {
        inputTokens: rawUsage.input_tokens,
        outputTokens: rawUsage.output_tokens,
        totalTokens: rawUsage.total_tokens,
      };
    } else if (response.usage !== null && response.usage !== undefined)
      throw new Error('Invalid usage');
    const assumptions = analysis.assumptions.map((assumption) => assumption.trim());
    const conclusion = analysis.conclusion.trim();
    return {
      status: 'ready',
      draft: {
        options,
        advisory:
          recommendation === null
            ? null
            : {
                recommendedOptionKey: recommendation,
                explanation: [
                  conclusion,
                  ...assumptions.map((assumption) => `Assumption: ${assumption}`),
                ].join('\n\n'),
                source: 'AI-generated poll analysis',
                model: response.model,
                provenance,
              },
        conclusion,
        assumptions,
        responseId: response.id,
        model: response.model,
        generatedAt,
        usage,
      },
    };
  } catch {
    return { status: 'failed', reason: 'invalid_output' };
  }
}

/** Explicitly configured server adapter. It returns a reviewable draft and never saves or votes. */
export function createPollAnalysisAdapter(
  options: PollAnalysisAdapterOptions = {},
): PollAnalysisAdapter {
  if (options.mode !== 'responses')
    return {
      mode: 'disabled',
      async analyze() {
        return { status: 'disabled' };
      },
    };
  const timeoutMs = options.timeoutMs ?? 30_000;
  const fetchAnalysis = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  let endpoint: string | null = null;
  try {
    const url = new URL(options.endpoint);
    if (url.protocol === 'http:' || url.protocol === 'https:') endpoint = url.href;
  } catch {
    /* Unconfigured endpoints yield an explicit result below. */
  }
  const configured =
    endpoint !== null &&
    text(options.apiKey) &&
    text(options.model) &&
    integer(options.maxOutputTokens) &&
    options.maxOutputTokens > 0 &&
    integer(timeoutMs) &&
    timeoutMs > 0 &&
    timeoutMs <= 2_147_483_647 &&
    typeof fetchAnalysis === 'function';
  return {
    mode: 'responses',
    async analyze(request, signal) {
      if (!configured || !endpoint) return { status: 'failed', reason: 'configuration' };
      if (signal?.aborted) return { status: 'failed', reason: 'cancelled' };
      if (!validRequest(request)) return { status: 'failed', reason: 'input' };
      // Preserve the submitted draft even if a caller edits its own objects during the request.
      const snapshot = structuredClone(request);
      const controller = new AbortController();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let stopReason: 'timeout' | 'cancelled' | undefined;
      let onAbort: (() => void) | undefined;
      const stop = new Promise<PollAnalysisResult>((resolve) => {
        const finish = (reason: 'timeout' | 'cancelled') => {
          if (stopReason) return;
          stopReason = reason;
          controller.abort();
          resolve({ status: 'failed', reason });
        };
        timeout = setTimeout(() => finish('timeout'), timeoutMs);
        onAbort = () => finish('cancelled');
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      const operation = (async (): Promise<PollAnalysisResult> => {
        try {
          const response = await fetchAnalysis(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${options.apiKey}`,
            },
            signal: controller.signal,
            body: JSON.stringify({
              model: options.model,
              store: false,
              max_output_tokens: options.maxOutputTokens,
              input: [
                { role: 'developer', content: INSTRUCTIONS },
                { role: 'user', content: JSON.stringify(snapshot) },
              ],
              text: {
                format: {
                  type: 'json_schema',
                  name: 'tanduna_poll_analysis',
                  strict: true,
                  schema: analysisSchema(snapshot.options.map((option) => option.key)),
                },
              },
            }),
          });
          if (response.status < 200 || response.status >= 300)
            return { status: 'failed', reason: 'provider', httpStatus: response.status };
          let payload: unknown;
          try {
            payload = await response.json();
          } catch (error) {
            return {
              status: 'failed',
              reason: stopReason ?? (error instanceof SyntaxError ? 'invalid_output' : 'network'),
            };
          }
          const generatedAt = now();
          if (!integer(generatedAt)) return { status: 'failed', reason: 'configuration' };
          return parseDraft(payload, snapshot, generatedAt);
        } catch {
          return { status: 'failed', reason: stopReason ?? 'network' };
        }
      })();
      try {
        return await Promise.race([operation, stop]);
      } finally {
        if (timeout !== undefined) clearTimeout(timeout);
        if (onAbort) signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}
