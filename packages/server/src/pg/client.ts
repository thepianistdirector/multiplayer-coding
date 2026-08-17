import type { Pool, PoolClient } from 'pg';
import { createPool, createServicePool } from '@multiplayer/db';
import type { AppAdapters } from '../app.js';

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
    throw error;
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
