import { DomainError } from '@multiplayer/domain';
import {
  assertFeedbackReplay,
  claimFeedbackReconciliationBudget,
  FEEDBACK_CONTROL_TOPIC,
  FEEDBACK_CONTROL_ID,
  FEEDBACK_CHECK_INTERVAL_MS,
  FEEDBACK_TOPIC,
  newFeedbackRecord,
  type FeedbackRecord,
  type FeedbackStore,
} from '../feedback.js';
import { withService, type Pool, type PoolClient } from './client.js';

export function pgFeedbackStore(pool: Pool): FeedbackStore {
  const id = (nonce: string) => `feedback:${nonce}`;
  async function find(tx: PoolClient, nonce: string): Promise<FeedbackRecord | null> {
    const rows = await tx.query<{ payload: FeedbackRecord }>(
      'SELECT payload FROM outbox WHERE id = $1 AND type = $2 FOR UPDATE',
      [id(nonce), FEEDBACK_TOPIC],
    );
    return rows.rows[0]?.payload ?? null;
  }
  async function save(tx: PoolClient, record: FeedbackRecord): Promise<void> {
    await tx.query(
      'UPDATE outbox SET payload = $2::jsonb, processed_at = $3 WHERE id = $1 AND type = $4',
      [
        id(record.input.nonce),
        JSON.stringify(record),
        record.status === 'PENDING' ? null : Date.now(),
        FEEDBACK_TOPIC,
      ],
    );
  }
  return {
    admit: (input, address, binding, at) =>
      withService(pool, 'feedback', async (tx) => {
        // One short admission transaction serializes the global cap and nonce insert across instances.
        await tx.query('SELECT pg_advisory_xact_lock(76124, 1)');
        const existing = await find(tx, input.nonce);
        if (existing) {
          assertFeedbackReplay(existing, input, binding);
          return { record: existing, dispatch: false };
        }
        const recent = await tx.query<{ payload: FeedbackRecord }>(
          'SELECT payload FROM outbox WHERE type = $1 AND created_at > $2 ORDER BY created_at DESC LIMIT 31',
          [FEEDBACK_TOPIC, at - 60 * 60_000],
        );
        const record = newFeedbackRecord(
          input,
          address,
          binding,
          at,
          recent.rows.map((row) => row.payload),
        );
        await tx.query(
          'INSERT INTO outbox (id, type, payload, created_at, attempts) VALUES ($1, $2, $3::jsonb, $4, 0)',
          [id(input.nonce), FEEDBACK_TOPIC, JSON.stringify(record), at],
        );
        return { record, dispatch: true };
      }),
    claimCheck: (nonce, binding, at) =>
      withService(pool, 'feedback', async (tx) => {
        // Shared across receipts/instances, separate from the short submission admission lock.
        await tx.query('SELECT pg_advisory_xact_lock(76124, 2)');
        const record = await find(tx, nonce);
        if (!record) throw new DomainError('NOT_FOUND', 'Feedback not found');
        assertFeedbackReplay(record, record.input, binding);
        if (record.status !== 'PENDING' || record.nextCheckAt > at) return { record, check: false };
        const control = await tx.query<{ payload: number[] }>(
          'SELECT payload FROM outbox WHERE id = $1 AND type = $2 FOR UPDATE',
          [FEEDBACK_CONTROL_ID, FEEDBACK_CONTROL_TOPIC],
        );
        const budget = claimFeedbackReconciliationBudget(control.rows[0]?.payload ?? [], at);
        if (budget === null) return { record, check: false };
        await tx.query(
          `INSERT INTO outbox (id, type, payload, created_at, attempts) VALUES ($1, $2, $3::jsonb, $4, 0)
           ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload WHERE outbox.type = EXCLUDED.type`,
          [FEEDBACK_CONTROL_ID, FEEDBACK_CONTROL_TOPIC, JSON.stringify(budget), at],
        );
        record.nextCheckAt = at + FEEDBACK_CHECK_INTERVAL_MS;
        await save(tx, record);
        return { record, check: true };
      }),
    settle: (nonce, status, receipt) =>
      withService(pool, 'feedback', async (tx) => {
        const record = await find(tx, nonce);
        if (!record) throw new DomainError('NOT_FOUND', 'Feedback not found');
        if (record.status === 'PENDING') {
          record.status = status;
          record.receipt = receipt;
          await save(tx, record);
        }
        return record;
      }),
  };
}
