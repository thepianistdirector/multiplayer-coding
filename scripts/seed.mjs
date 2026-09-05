#!/usr/bin/env node
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

register(new URL('./typescript-loader.mjs', import.meta.url), import.meta.url);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const persistence =
  process.env.PERSISTENCE_MODE === 'postgres' ||
  (Boolean(process.env.DATABASE_URL) &&
    process.env.PERSISTENCE_MODE !== 'file' &&
    process.env.PERSISTENCE_MODE !== 'memory')
    ? 'postgres'
    : 'file';

if (persistence === 'postgres') {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required when PERSISTENCE_MODE=postgres');
  const db = await import(pathToFileURL(path.join(root, 'packages/db/src/index.ts')).href);
  const server = await import(pathToFileURL(path.join(root, 'packages/server/src/index.ts')).href);
  const owner = db.createPool(url);
  try {
    await db.migrate(owner);
  } finally {
    await owner.end();
  }
  const app = new server.PgApp({
    pool: db.createPool(db.appDatabaseUrl(url)),
    servicePool: db.createServicePool(url),
  });
  try {
    await server.seedApp(app);
  } finally {
    await app.servicePool.end();
    await app.pool.end();
  }
  console.log('Seeded through PgApp');
} else {
  const server = await import(pathToFileURL(path.join(root, 'packages/server/src/seed.ts')).href);
  const persist = await import(pathToFileURL(path.join(root, 'packages/server/src/persist.ts')).href);
  const app = await server.seedApp();
  const file = path.resolve(process.cwd(), process.env.DATA_DIR ?? '.data', 'app.json');
  await persist.persistDatabase(app.db, file);
  console.log('Seeded', file, 'projects=', app.db.projects.length, 'users=', app.db.users.length);
}
