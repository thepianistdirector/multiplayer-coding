import { FEEDBACK_TOPIC, FEEDBACK_CONTROL_TOPIC } from '../feedback.js';
import { createId, now } from '../ids.js';
import { writeNotification } from './authz.js';
import { withService, type Pool, type PoolClient } from './client.js';

export const OUTBOX_TOPIC_NOTIFICATION = 'notification';
export const OUTBOX_DRAINER_ACTOR = 'outbox';

const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_MAX_ATTEMPTS = 5;
const LAST_ERROR_MAX = 2000;

export interface OutboxJob {
  id: string;
  topic: string;
  payload: unknown;
  createdAt: number;
  attempts: number;
  lastError: string | null;
}

export interface DrainOutboxOptions {
  batchSize?: number;
  maxAttempts?: number;
  /** Invoked after rows are locked, before handlers commit. Used to prove SKIP LOCKED. */
  onBatchClaimed?: (jobs: OutboxJob[]) => Promise<void>;
}

export interface DrainOutboxResult {
  claimed: number;
  processed: number;
  failed: number;
  deadLettered: number;
}

export type OutboxHandler = (job: OutboxJob, tx: PoolClient) => Promise<void>;

export interface NotificationOutboxPayload {
  userId: string;
  title: string;
  body: string;
}

export async function enqueueOutbox(
  tx: PoolClient,
  input: { topic: string; payload: unknown },
): Promise<string> {
  const id = createId('obx');
  await tx.query(
    `INSERT INTO outbox (id, type, payload, created_at, attempts)
     VALUES ($1, $2, $3::jsonb, $4, 0)`,
    [id, input.topic, JSON.stringify(input.payload ?? null), now()],
  );
  return id;
}

export async function enqueueNotification(
  tx: PoolClient,
  input: NotificationOutboxPayload,
): Promise<string> {
  return enqueueOutbox(tx, { topic: OUTBOX_TOPIC_NOTIFICATION, payload: input });
}

export async function processOutboxJob(job: OutboxJob, tx: PoolClient): Promise<void> {
  if (job.topic !== OUTBOX_TOPIC_NOTIFICATION) throw new Error('Unsupported notification topic');
  const payload = asNotificationPayload(job.payload);
  await writeNotification(tx, payload.userId, payload.title, payload.body);
}

export async function drainOutbox(
  pool: Pool,
  handler: OutboxHandler,
  options: DrainOutboxOptions = {},
): Promise<DrainOutboxResult> {
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  return withService(pool, OUTBOX_DRAINER_ACTOR, async (tx) => {
    const claimed = await tx.query(
      `SELECT id, type, payload, created_at, attempts, last_error
       FROM outbox
       WHERE processed_at IS NULL
         AND dead_lettered_at IS NULL
         AND type <> ALL($2::text[])
         AND ($3::text IS NULL OR type = $3)
       ORDER BY created_at ASC, id ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize, [FEEDBACK_TOPIC, FEEDBACK_CONTROL_TOPIC, 'contact_email'], handler === processOutboxJob ? OUTBOX_TOPIC_NOTIFICATION : null],
    );
    const jobs = (claimed.rows as Record<string, unknown>[]).map(mapOutboxJob);
    if (options.onBatchClaimed) await options.onBatchClaimed(jobs);
    const result: DrainOutboxResult = {
      claimed: claimed.rowCount ?? 0,
      processed: 0,
      failed: 0,
      deadLettered: 0,
    };
    for (const job of jobs) {
      await tx.query('SAVEPOINT outbox_job');
      try {
        await handler(job, tx);
        await tx.query(
          `UPDATE outbox
           SET processed_at = $1, last_error = NULL
           WHERE id = $2`,
          [now(), job.id],
        );
        await tx.query('RELEASE SAVEPOINT outbox_job');
        result.processed += 1;
      } catch (error) {
        await tx.query('ROLLBACK TO SAVEPOINT outbox_job');
        await tx.query('RELEASE SAVEPOINT outbox_job');
        const attempts = job.attempts + 1;
        const deadLetter = attempts >= maxAttempts;
        await tx.query(
          `UPDATE outbox
           SET attempts = $1, last_error = $2, dead_lettered_at = $3
           WHERE id = $4`,
          [attempts, truncateError(error), deadLetter ? now() : null, job.id],
        );
        result.failed += 1;
        if (deadLetter) result.deadLettered += 1;
      }
    }
    return result;
  });
}

function mapOutboxJob(row: Record<string, unknown>): OutboxJob {
  return {
    id: asText(row.id, 'id'),
    topic: asText(row.type, 'type'),
    payload: row.payload,
    createdAt: asEpochValue(row.created_at),
    attempts: asEpochValue(row.attempts),
    lastError: typeof row.last_error === 'string' ? row.last_error : null,
  };
}

function asNotificationPayload(payload: unknown): NotificationOutboxPayload {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid notification payload');
  }
  const row = payload as Record<string, unknown>;
  if (
    typeof row.userId !== 'string' ||
    typeof row.title !== 'string' ||
    typeof row.body !== 'string'
  ) {
    throw new Error('Invalid notification payload');
  }
  return { userId: row.userId, title: row.title, body: row.body };
}

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new Error(`Invalid outbox ${field}`);
}

function asEpochValue(value: unknown): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error('Invalid outbox epoch value');
}

function truncateError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > LAST_ERROR_MAX ? message.slice(0, LAST_ERROR_MAX) : message;
}
