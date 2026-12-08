import Anthropic from '@anthropic-ai/sdk';
import { canonicalize } from '@multiplayer/domain';
import {
  TASK_PUBLICATION_REVIEW_INSTRUCTIONS,
  TASK_PUBLICATION_REVIEW_SCOPE,
  createTaskPublicationReviewRequest,
  parseTaskPublicationReviewOutput,
  taskPublicationReviewSchema,
  type TaskPublicationReviewAdapter,
  type TaskPublicationReviewFailure,
  type TaskPublicationReviewRequest,
  type TaskPublicationReviewResult,
} from './task-publication-review.js';

/** One Claude Messages API call, as observed in its response. */
export interface AnthropicTaskReviewEvidence {
  /** An injected transport always produces fixture evidence, even if it returns a passing verdict. */
  readonly kind: 'provider' | 'fixture';
  readonly source: 'anthropic_messages';
  readonly responseId: string;
  readonly requestedModel: string;
  /** The model the response reports. */
  readonly model: string;
  readonly requestedEffort: AnthropicReviewEffort;
  readonly startedAt: number;
  readonly receivedAt: number;
  readonly usage: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cacheReadInputTokens: number;
    readonly cacheCreationInputTokens: number;
  };
  /** Estimated from usage at the configured prices; the provider bill is the authority. */
  readonly estimatedCostMicroUsd: number;
}

export type AnthropicReviewEffort = 'low' | 'medium' | 'high';

/** USD per million tokens for the requested model. */
export interface AnthropicReviewPricing {
  readonly inputPerMTok: number;
  readonly outputPerMTok: number;
  readonly cacheReadPerMTok: number;
  readonly cacheWritePerMTok: number;
}

/**
 * A monthly budget held as reservations. A call starts only after its worst case is reserved
 * atomically; the reservation is then settled to the estimated actual cost. A reservation that
 * is never settled (crash, lost response, failed write) keeps counting at its worst case.
 */
export interface AnthropicReviewBudget {
  /** Reserves `microUsd` in the UTC month of `now`. Returns the reservation id, or null when it does not fit. */
  reserve(now: number, microUsd: number): Promise<string | null>;
  /** Replaces a reservation's amount with the estimated actual cost. */
  settle(reservationId: string, microUsd: number, reference: string | null): Promise<void>;
}

export interface AnthropicTaskReviewOptions {
  apiKey: string;
  model: string;
  effort: AnthropicReviewEffort;
  /** Covers thinking and the JSON answer together. */
  maxOutputTokens: number;
  pricing: AnthropicReviewPricing;
  budget: AnthropicReviewBudget;
  /** Whole review deadline, counted from the start of review(). */
  timeoutMs?: number;
  /** Test-only transport. Its results are always labelled fixture, never provider evidence. */
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

/** Pinned so an ANTHROPIC_BASE_URL in the environment can never redirect the key or the verdict. */
/** First millisecond of the UTC calendar month that contains `now`. */
export function utcMonthStart(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export const ANTHROPIC_API_ORIGIN = 'https://api.anthropic.com';
/** Room for message framing and provider-side formatting tokens around the request body. */
const INPUT_OVERHEAD_TOKENS = 4_096;

function micro(tokens: number, perMTok: number): number {
  return Math.ceil(tokens * perMTok);
}

export function estimateAnthropicReviewCostMicroUsd(
  usage: AnthropicTaskReviewEvidence['usage'],
  pricing: AnthropicReviewPricing,
): number {
  return (
    micro(usage.inputTokens, pricing.inputPerMTok) +
    micro(usage.outputTokens, pricing.outputPerMTok) +
    micro(usage.cacheReadInputTokens, pricing.cacheReadPerMTok) +
    micro(usage.cacheCreationInputTokens, pricing.cacheWritePerMTok)
  );
}

/**
 * Worst case before the call: every output token used, and one input token per UTF-8 byte of the
 * whole request body (a token always covers at least one byte) plus framing overhead.
 */
export function worstCaseAnthropicReviewCostMicroUsd(
  requestBodyBytes: number,
  maxOutputTokens: number,
  pricing: AnthropicReviewPricing,
): number {
  return (
    micro(requestBodyBytes + INPUT_OVERHEAD_TOKENS, Math.max(pricing.inputPerMTok, pricing.cacheWritePerMTok)) +
    micro(maxOutputTokens, pricing.outputPerMTok)
  );
}

function count(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;
}

function validOptions(config: AnthropicTaskReviewOptions, timeoutMs: number): boolean {
  const price = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  return (
    typeof config.apiKey === 'string' &&
    config.apiKey.trim().length > 0 &&
    typeof config.model === 'string' &&
    config.model.trim().length > 0 &&
    ['low', 'medium', 'high'].includes(config.effort) &&
    Number.isSafeInteger(config.maxOutputTokens) &&
    config.maxOutputTokens > 0 &&
    config.maxOutputTokens <= 64_000 &&
    Number.isSafeInteger(timeoutMs) &&
    timeoutMs > 0 &&
    timeoutMs <= 600_000 &&
    !!config.pricing &&
    price(config.pricing.inputPerMTok) &&
    price(config.pricing.outputPerMTok) &&
    price(config.pricing.cacheReadPerMTok) &&
    price(config.pricing.cacheWritePerMTok) &&
    typeof config.budget?.reserve === 'function' &&
    typeof config.budget?.settle === 'function' &&
    (config.fetch === undefined || typeof config.fetch === 'function')
  );
}

export function createAnthropicTaskReviewAdapter(
  configuration: AnthropicTaskReviewOptions,
): TaskPublicationReviewAdapter {
  // Capture configuration so later caller edits cannot change an in-flight request.
  const config = { ...configuration, pricing: { ...configuration.pricing } };
  return {
    mode: 'anthropic',
    async review(original, options = {}) {
      const enteredAt = Date.now();
      const binding = {
        requestId: typeof original?.requestId === 'string' ? original.requestId : '',
        snapshotHash: typeof original?.snapshotHash === 'string' ? original.snapshotHash : '',
        scope: TASK_PUBLICATION_REVIEW_SCOPE,
      };
      const fail = (reason: TaskPublicationReviewFailure, httpStatus?: number): TaskPublicationReviewResult =>
        Object.freeze({ ...binding, status: 'FAILED' as const, reason, ...(httpStatus === undefined ? {} : { httpStatus }) });
      let request: TaskPublicationReviewRequest;
      try {
        if (!original || typeof original !== 'object' || Object.keys(original).length !== 3) return fail('input');
        request = await createTaskPublicationReviewRequest(original.requestId, original.snapshot);
        if (request.snapshotHash !== binding.snapshotHash) return fail('input');
      } catch {
        return fail('input');
      }
      const timeoutMs = config.timeoutMs ?? 110_000;
      if (!validOptions(config, timeoutMs)) return fail('configuration');
      const now = config.now ?? Date.now;
      const startedAt = now();
      if (!Number.isSafeInteger(startedAt) || startedAt < 0) return fail('configuration');
      if (options.signal?.aborted) return fail('cancelled');

      const params = {
        model: config.model,
        max_tokens: config.maxOutputTokens,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: config.effort,
          format: { type: 'json_schema', schema: taskPublicationReviewSchema(request) },
        },
        system: TASK_PUBLICATION_REVIEW_INSTRUCTIONS,
        messages: [{ role: 'user', content: canonicalize(request) }],
      };
      const worstCase = worstCaseAnthropicReviewCostMicroUsd(
        new TextEncoder().encode(JSON.stringify(params)).length,
        config.maxOutputTokens,
        config.pricing,
      );
      try {
        await options.onRunning?.(Object.freeze({ ...binding, status: 'RUNNING' as const, startedAt }));
      } catch {
        return fail('lifecycle');
      }
      if (options.signal?.aborted) return fail('cancelled');
      if (timeoutMs - (Date.now() - enteredAt) <= 0) return fail('timeout');

      // Reserve right before the dispatch, stamped with the dispatch clock, so the month that pays
      // for a call is the month it was sent in.
      // A reservation that returns in a later UTC month than it was stamped with is released and
      // made again, so the month whose balance admitted the call is the month it is sent in.
      let reservation: string | null = null;
      for (let tries = 0; tries < 2 && reservation === null; tries++) {
        const reservedAt = now();
        if (!Number.isSafeInteger(reservedAt) || reservedAt < startedAt) return fail('configuration');
        let id: string | null;
        try {
          id = await config.budget.reserve(reservedAt, worstCase);
        } catch {
          return fail('lifecycle');
        }
        if (id === null) return fail('monthly_budget');
        if (utcMonthStart(now()) === utcMonthStart(reservedAt)) {
          reservation = id;
        } else {
          await config.budget.settle(id, 0, null).catch(() => undefined);
        }
      }
      if (reservation === null) return fail('lifecycle');
      const reservationId = reservation;
      // Settling only lowers a reservation to what was spent; if it fails, the worst case stays counted.
      const settle = async (microUsd: number, reference: string | null) => {
        try {
          await config.budget.settle(reservationId, microUsd, reference);
        } catch {
          /* the reservation keeps its worst case */
        }
      };
      if (options.signal?.aborted) {
        await settle(0, null);
        return fail('cancelled');
      }
      const remainingMs = timeoutMs - (Date.now() - enteredAt);
      if (remainingMs <= 0) {
        await settle(0, null);
        return fail('timeout');
      }

      const controller = new AbortController();
      const onAbort = () => controller.abort();
      options.signal?.addEventListener('abort', onAbort, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, remainingMs);
      const client = new Anthropic({
        apiKey: config.apiKey,
        baseURL: ANTHROPIC_API_ORIGIN,
        // One dispatch per reservation: a retry after a lost response could be billed twice.
        maxRetries: 0,
        timeout: remainingMs,
        ...(config.fetch ? { fetch: config.fetch } : {}),
      });
      try {
        let message;
        try {
          message = await client.messages.create(
            params as unknown as Anthropic.Messages.MessageCreateParamsNonStreaming,
            { signal: controller.signal },
          );
        } catch (error) {
          // An error response is not billed. A request cut off in flight may have been, so it keeps its worst case.
          if (!timedOut && !options.signal?.aborted && error instanceof Anthropic.APIError && typeof error.status === 'number') {
            await settle(0, null);
            return fail('provider', error.status);
          }
          if (timedOut || error instanceof Anthropic.APIConnectionTimeoutError) return fail('timeout');
          if (options.signal?.aborted || error instanceof Anthropic.APIUserAbortError) return fail('cancelled');
          return fail('network');
        }
        const response = message as unknown as {
          id?: unknown;
          model?: unknown;
          stop_reason?: unknown;
          content?: unknown;
          usage?: Record<string, unknown>;
        };
        const inputTokens = count(response.usage?.input_tokens);
        const outputTokens = count(response.usage?.output_tokens);
        const usage =
          inputTokens === null || outputTokens === null
            ? null
            : {
                inputTokens,
                outputTokens,
                cacheReadInputTokens: count(response.usage?.cache_read_input_tokens) ?? 0,
                cacheCreationInputTokens: count(response.usage?.cache_creation_input_tokens) ?? 0,
              };
        const cost = usage ? estimateAnthropicReviewCostMicroUsd(usage, config.pricing) : worstCase;
        await settle(cost, typeof response.id === 'string' ? response.id.slice(0, 200) : null);
        if (timedOut) return fail('timeout');
        if (options.signal?.aborted) return fail('cancelled');
        if (response.stop_reason === 'refusal') return fail('declined');
        if (response.stop_reason === 'max_tokens') return fail('incomplete');
        if (response.stop_reason !== 'end_turn' || usage === null) return fail('invalid_output');
        if (typeof response.id !== 'string' || !response.id || typeof response.model !== 'string' || !response.model)
          return fail('invalid_output');
        const texts = Array.isArray(response.content)
          ? response.content.filter(
              (block): block is { type: 'text'; text: string } =>
                !!block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string',
            )
          : [];
        if (texts.length !== 1) return fail('invalid_output');
        let parsed;
        try {
          parsed = parseTaskPublicationReviewOutput(JSON.parse(texts[0]!.text), request);
        } catch {
          return fail('invalid_output');
        }
        const receivedAt = now();
        if (!Number.isSafeInteger(receivedAt) || receivedAt < startedAt) return fail('configuration');
        const evidence: AnthropicTaskReviewEvidence = {
          kind: config.fetch === undefined ? 'provider' : 'fixture',
          source: 'anthropic_messages',
          responseId: response.id,
          requestedModel: config.model,
          model: response.model,
          requestedEffort: config.effort,
          startedAt,
          receivedAt,
          usage,
          estimatedCostMicroUsd: cost,
        };
        return Object.freeze({ ...binding, startedAt, ...parsed, evidence });
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}
