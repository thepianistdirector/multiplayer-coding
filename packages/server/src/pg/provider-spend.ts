import type { Pool } from 'pg';
import { createId } from '@multiplayer/domain';
import type { AnthropicReviewBudget } from '../task-publication-anthropic.js';

export const PUBLICATION_REVIEW_SPEND_SOURCE = 'anthropic_publication_review' as const;

/** First millisecond of the UTC calendar month that contains `now`. */
export function utcMonthStart(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/**
 * Monthly budget for paid publication reviews, read from and written to `provider_spend` through
 * the service pool. Concurrent reviews can overshoot by at most their own worst cases; the
 * provider's spend limit is the hard cap.
 */
export function createPgPublicationReviewBudget(
  servicePool: Pool,
  monthlyCapMicroUsd: number,
): AnthropicReviewBudget {
  if (!Number.isSafeInteger(monthlyCapMicroUsd) || monthlyCapMicroUsd < 0) {
    throw new TypeError('Invalid monthly publication review cap');
  }
  return {
    async remainingMicroUsd(now) {
      const { rows } = await servicePool.query<{ spent: string | null }>(
        'SELECT sum(micro_usd)::text AS spent FROM public.provider_spend WHERE source = $1 AND occurred_at >= $2',
        [PUBLICATION_REVIEW_SPEND_SOURCE, utcMonthStart(now)],
      );
      return monthlyCapMicroUsd - Number(rows[0]?.spent ?? 0);
    },
    async record(spend) {
      await servicePool.query(
        'INSERT INTO public.provider_spend (id, source, occurred_at, micro_usd, reference) VALUES ($1, $2, $3, $4, $5)',
        [createId('spend'), PUBLICATION_REVIEW_SPEND_SOURCE, spend.occurredAt, spend.microUsd, spend.reference],
      );
    },
  };
}
