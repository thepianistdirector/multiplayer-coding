import { appDatabaseUrl, createPool, createServicePool, migrate } from '@multiplayer/db';
import { PgApp } from './app.js';

export async function createPgRuntime(databaseUrl: string): Promise<PgApp> {
  const owner = createPool(databaseUrl);
  try {
    await migrate(owner);
  } finally {
    await owner.end();
  }
  return new PgApp({
    pool: createPool(appDatabaseUrl(databaseUrl)),
    servicePool: createServicePool(databaseUrl),
  });
}
