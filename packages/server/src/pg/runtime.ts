import { appDatabaseUrl, createPool, createServicePool, migrate } from '@multiplayer/db';
import { PgApp } from './app.js';

export async function createPgRuntime(databaseUrl: string): Promise<PgApp> {
  const migrationMode = process.env.DATABASE_MIGRATIONS_MODE ?? 'apply';
  if (migrationMode !== 'apply' && migrationMode !== 'external') {
    throw new Error('DATABASE_MIGRATIONS_MODE must be apply or external');
  }
  // Hosted releases apply migrations before deployment. Local development keeps
  // its existing automatic setup unless that release mode is explicitly selected.
  if (migrationMode === 'apply') {
    const owner = createPool(databaseUrl);
    try {
      await migrate(owner);
    } finally {
      await owner.end();
    }
  }
  return new PgApp({
    pool: createPool(appDatabaseUrl(databaseUrl)),
    servicePool: createServicePool(databaseUrl),
  });
}
