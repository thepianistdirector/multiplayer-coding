#!/usr/bin/env node
// Migrate the database in DATABASE_URL and load the demo data.
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

register(new URL('./typescript-loader.mjs', import.meta.url), import.meta.url);

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
console.log('Seeded the demo data');
