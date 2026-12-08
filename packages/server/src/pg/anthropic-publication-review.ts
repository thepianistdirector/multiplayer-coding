import type { Pool } from 'pg';
import {
  createAnthropicTaskReviewAdapter,
  type AnthropicReviewEffort,
  type AnthropicReviewPricing,
} from '../task-publication-anthropic.js';
import type { TaskPublicationReviewAdapter } from '../task-publication-review.js';
import type { TaskPublicationReviewRecovery } from '../task-publication-types.js';
import { createPgPublicationReviewBudget } from './provider-spend.js';

/** USD per million tokens, Claude API first-party list prices. Cache writes use the 5-minute rate. */
export const ANTHROPIC_REVIEW_PRICING: Readonly<Record<string, AnthropicReviewPricing>> = Object.freeze({
  'claude-opus-5-5': { inputPerMTok: 4, outputPerMTok: 20, cacheReadPerMTok: 0.2, cacheWritePerMTok: 5 },
  'claude-sonnet-5-5': { inputPerMTok: 2, outputPerMTok: 10, cacheReadPerMTok: 0.1, cacheWritePerMTok: 2.5 },
});

/** The adapter's whole deadline; the recovery window below is longer, so a live call is never replaced. */
const REVIEW_TIMEOUT_MS = 110_000;
/** Lucas's ceiling for paid publication review (2026-12-08). A configured cap can only be lower. */
export const PUBLICATION_REVIEW_MAX_MONTHLY_CAP_USD = 50;
const MAX_OUTPUT_TOKENS = 16_000;

/**
 * Paid publication review on the Claude API, off unless TANDUNA_PUBLICATION_REVIEW_PROVIDER=anthropic.
 * Once asked for, a missing key or an invalid setting fails the runtime instead of silently disabling review.
 */
export function anthropicPublicationReviewFromEnv(
  env: NodeJS.Dict<string>,
  servicePool: Pool,
): { adapter: TaskPublicationReviewAdapter; recovery: TaskPublicationReviewRecovery } | null {
  if (env.TANDUNA_PUBLICATION_REVIEW_PROVIDER !== 'anthropic') return null;
  const apiKey = env.ANTHROPIC_REVIEW_API_KEY?.trim();
  if (!apiKey) throw new Error('ANTHROPIC_REVIEW_API_KEY is required when TANDUNA_PUBLICATION_REVIEW_PROVIDER=anthropic');
  const model = env.TANDUNA_PUBLICATION_REVIEW_MODEL?.trim() || 'claude-opus-5-5';
  const pricing = Object.hasOwn(ANTHROPIC_REVIEW_PRICING, model) ? ANTHROPIC_REVIEW_PRICING[model] : undefined;
  if (!pricing) throw new Error(`No price is configured for publication review model ${model}`);
  const effort = (env.TANDUNA_PUBLICATION_REVIEW_EFFORT?.trim() || 'medium') as AnthropicReviewEffort;
  if (!['low', 'medium', 'high'].includes(effort)) throw new Error('TANDUNA_PUBLICATION_REVIEW_EFFORT must be low, medium or high');
  const capUsd = Number(env.TANDUNA_PUBLICATION_REVIEW_MONTHLY_CAP_USD ?? '50');
  if (!Number.isFinite(capUsd) || capUsd <= 0 || capUsd > PUBLICATION_REVIEW_MAX_MONTHLY_CAP_USD) {
    throw new Error(`TANDUNA_PUBLICATION_REVIEW_MONTHLY_CAP_USD must be a number above 0 and at most ${PUBLICATION_REVIEW_MAX_MONTHLY_CAP_USD}`);
  }
  return {
    adapter: createAnthropicTaskReviewAdapter({
      apiKey,
      model,
      effort,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      pricing,
      budget: createPgPublicationReviewBudget(servicePool, Math.round(capUsd * 1_000_000)),
      timeoutMs: REVIEW_TIMEOUT_MS,
    }),
    // A retry is refused until the running attempt has certainly ended: the adapter gives up 110 s
    // after it is entered, and the extra 70 s cover persisting RUNNING before it and the verdict after it.
    recovery: { timeoutMs: 180_000, graceMs: 10_000 },
  };
}
