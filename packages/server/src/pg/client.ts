import type { Pool, PoolClient } from 'pg';
import { createPool, createServicePool } from '@multiplayer/db';
import type { AppAdapters } from '../app.js';
import { DomainError } from '@multiplayer/domain';

export type { Pool, PoolClient };

export interface PgContext {
  pool: Pool;
  servicePool: Pool;
  adapters: AppAdapters;
}

export function createAppPool(url: string): Pool {
  return createPool(url);
}

export { createServicePool };

export function parseQuotaDetail(error: unknown): { used: number; max: number } | null {
  if (!error || typeof error !== 'object' || (error as { code?: unknown }).code !== 'P0001') {
    return null;
  }
  const detail = (error as { detail?: unknown }).detail;
  if (typeof detail !== 'string') return null;
  const match = /^used=(\d+),max=(\d+(?:\.\d+)?)$/.exec(detail);
  if (!match) return null;
  const used = Number(match[1]);
  const max = Number(match[2]);
  return Number.isFinite(used) && Number.isFinite(max) ? { used, max } : null;
}

/**
 * Turns lock contention into a domain error.
 *
 * 0021 gives app_user a 3s lock_timeout, so a waiter on a contended user row now fails
 * instead of hanging. A reviewer showed what that failure looked like: a legitimate
 * sign-in surfaced the raw driver `DatabaseError` with SQLSTATE 55P03 after three
 * seconds. Contention is not a client error the caller can fix by changing input, and
 * it must not escape as a driver message — the same reasoning as collapsing 22021 on
 * unstorable addresses.
 *
 * 25P03/40001/40P01 (idle-in-transaction timeout, serialization failure, deadlock) are
 * mapped alongside it: all four mean
 * "this attempt lost a race, the request may be retried".
 */
function asDomainErrorIfContention(error: unknown): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '55P03' || code === '25P03' || code === '40001' || code === '40P01') {
    return new DomainError('CONFLICT', 'Please try again');
  }
  return error;
}

export async function withActor<T>(
  pool: Pool,
  userId: string | null,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['app.user_id', userId ?? '']);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Connection may already be broken.
    }
    throw asDomainErrorIfContention(error);
  } finally {
    client.release();
  }
}

/** Same GUC/transaction shape as withActor, on the app_service pool. */
export async function withService<T>(
  pool: Pool,
  userId: string | null,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withActor(pool, userId, fn);
}
