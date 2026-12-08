import type { Pool } from 'pg';
import { createId } from '../ids.js';
import type { AnthropicReviewBudget } from '../task-publication-anthropic.js';

export const PUBLICATION_REVIEW_SPEND_SOURCE = 'anthropic_publication_review' as const;
/** One lock for every reservation of this source, so two reviews never read the same balance. */
const RESERVATION_LOCK = 7_402_113_901;

/** First millisecond of the UTC calendar month that contains `now`. */
export function utcMonthStart(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/**
 * Monthly budget for paid publication reviews, kept in `provider_spend` through the service pool.
 * A reservation is inserted at its worst case under a transaction-scoped advisory lock, so
 * concurrent reviews are admitted one at a time against the same balance.
 */
export function createPgPublicationReviewBudget(
  servicePool: Pool,
  monthlyCapMicroUsd: number,
): AnthropicReviewBudget {
  if (!Number.isSafeInteger(monthlyCapMicroUsd) || monthlyCapMicroUsd < 0) {
    throw new TypeError('Invalid monthly publication review cap');
  }
  return {
    async reserve(now, microUsd) {
      if (!Number.isSafeInteger(microUsd) || microUsd < 0) throw new TypeError('Invalid reservation');
      const client = await servicePool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1)', [RESERVATION_LOCK]);
        const { rows } = await client.query<{ spent: string }>(
          'SELECT coalesce(sum(micro_usd), 0)::text AS spent FROM public.provider_spend WHERE source = $1 AND occurred_at >= $2',
          [PUBLICATION_REVIEW_SPEND_SOURCE, utcMonthStart(now)],
        );
        if (monthlyCapMicroUsd - Number(rows[0]?.spent ?? 0) < microUsd) {
          await client.query('ROLLBACK');
          return null;
        }
        const id = createId('spend');
        await client.query(
          'INSERT INTO public.provider_spend (id, source, occurred_at, micro_usd, reference) VALUES ($1, $2, $3, $4, NULL)',
          [id, PUBLICATION_REVIEW_SPEND_SOURCE, now, microUsd],
        );
        await client.query('COMMIT');
        return id;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    async settle(reservationId, microUsd, reference) {
      if (!Number.isSafeInteger(microUsd) || microUsd < 0) throw new TypeError('Invalid settlement');
      await servicePool.query(
        'UPDATE public.provider_spend SET micro_usd = $2, reference = $3 WHERE id = $1 AND source = $4',
        [reservationId, microUsd, reference, PUBLICATION_REVIEW_SPEND_SOURCE],
      );
    },
  };
}
