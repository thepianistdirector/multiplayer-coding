import { beforeEach } from 'vitest';
import { clearPublicReadCache } from '../lib/public-read-cache';

// Tests that need a store use PostgreSQL. Each worker has its own database, so files run
// in parallel and still empty every table.
process.env.TEST_PG_BASE_URL ??= process.env.TEST_PG_URL ?? 'postgres://postgres:postgres@localhost:5432/tanduna_web';
const database = new URL(process.env.TEST_PG_BASE_URL);
database.pathname += `_${process.env.VITEST_POOL_ID ?? '1'}`;
process.env.TEST_PG_URL = database.toString();
process.env.TEST_PG = '1';
// The app and service connections prefer these, which would send writes outside the worker database.
delete process.env.APP_DATABASE_URL;
delete process.env.SERVICE_DATABASE_URL;

// Public reads are cached per isolate (lib/public-read-cache.ts); each test starts with none.
beforeEach(() => {
  clearPublicReadCache();
});
