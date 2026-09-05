import { appDatabaseUrl, createPool, createServicePool, migrate, TENANT_TABLES } from '@multiplayer/db';
import type { Pool } from 'pg';
import { defaultAdapters, MultiplayerApp, type AppAdapters } from '../../src/app.js';
import type { AppContract, TrustedSeeding } from '../../src/contract.js';
import { emptyDatabase, type AppDatabase } from '../../src/models.js';
import { PgApp } from '../../src/pg/app.js';
import { seedApp } from '../../src/seed.js';

const ownerPools = new Map<string, Pool>();
const appPools = new Map<string, Pool>();
const servicePools = new Map<string, Pool>();

// Fixtures hold the seeding capability; route-facing code is handed a plain
// AppContract and so cannot reach createSeedUser at all.
export type TestApp = AppContract & TrustedSeeding & { adapters: AppAdapters };

export interface CreateTestAppOptions {
  adapters?: AppAdapters;
}

export function requiredDatabaseUrl(): string {
  const url = process.env.TEST_PG_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('TEST_PG_URL or DATABASE_URL is required when TEST_PG=1');
  return url;
}

function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`Invalid database name: ${name}`);
  }
  return `"${name}"`;
}

/** Create the database named in TEST_PG_URL / DATABASE_URL if it does not exist. */
export async function ensureTestDatabase(url = requiredDatabaseUrl()): Promise<string> {
  const parsed = new URL(url);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = createPool(adminUrl.toString(), { max: 2 });
  try {
    const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if ((found.rowCount ?? 0) === 0) {
      await admin.query(`CREATE DATABASE ${quoteIdent(dbName)}`);
    }
  } finally {
    await admin.end();
  }
  return url;
}

function ownerPoolFor(url: string): Pool {
  let pool = ownerPools.get(url);
  if (!pool) {
    pool = createPool(url, { max: 4 });
    ownerPools.set(url, pool);
  }
  return pool;
}

export async function resetPgTables(pool: Pool): Promise<void> {
  const existing = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables
     WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
    [[...TENANT_TABLES]],
  );
  const names = existing.rows.map((row) => `"${row.tablename}"`);
  if (names.length === 0) return;
  await pool.query(`TRUNCATE ${names.join(', ')} RESTART IDENTITY CASCADE`);
}

function appPoolFor(ownerUrl: string): Pool {
  const key = appDatabaseUrl(ownerUrl);
  let pool = appPools.get(key);
  if (!pool) {
    pool = createPool(key, { max: 4 });
    appPools.set(key, pool);
  }
  return pool;
}

function servicePoolFor(ownerUrl: string): Pool {
  const key = `${ownerUrl}::service`;
  let pool = servicePools.get(key);
  if (!pool) {
    pool = createServicePool(ownerUrl, { max: 4 });
    servicePools.set(key, pool);
  }
  return pool;
}

export async function createTestApp(options: CreateTestAppOptions = {}): Promise<TestApp> {
  const adapters = options.adapters ?? defaultAdapters();
  if (process.env.TEST_PG === '1') {
    const ownerUrl = await ensureTestDatabase(requiredDatabaseUrl());
    const owner = ownerPoolFor(ownerUrl);
    await migrate(owner);
    await resetPgTables(owner);
    return new PgApp({
      pool: appPoolFor(ownerUrl),
      servicePool: servicePoolFor(ownerUrl),
      adapters,
    });
  }
  return new MultiplayerApp(emptyDatabase(), adapters);
}

export async function createSeededTestApp(options: CreateTestAppOptions = {}): Promise<TestApp> {
  return seedApp(await createTestApp(options));
}

export async function resetTestApp(app: AppContract): Promise<void> {
  if (process.env.TEST_PG === '1') {
    await resetPgTables(ownerPoolFor(requiredDatabaseUrl()));
    return;
  }
  if (app instanceof MultiplayerApp) {
    const empty = emptyDatabase();
    for (const key of Object.keys(empty) as (keyof AppDatabase)[]) {
      (app.db[key] as unknown[]).length = 0;
    }
  }
}

export function ownerTestPool(): Pool | undefined {
  const url = process.env.TEST_PG_URL ?? process.env.DATABASE_URL;
  if (!url) return undefined;
  return ownerPools.get(url);
}
