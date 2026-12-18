import { appDatabaseUrl, createPool, createServicePool, migrate, TENANT_TABLES } from '@multiplayer/db';
import type { Pool } from 'pg';
import { defaultAdapters, type AppAdapters } from '../../src/app.js';
import type { AppContract, TrustedSeeding } from '../../src/contract.js';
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
  if (!url) throw new Error('TEST_PG_URL or DATABASE_URL is required');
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

const prepared = new Map<string, Promise<Pool>>();

/**
 * Creates and migrates the test database once. Migrations create roles shared by the whole
 * server, so workers preparing separate databases take turns.
 */
export function prepareTestDatabase(url = requiredDatabaseUrl()): Promise<Pool> {
  let ready = prepared.get(url);
  if (!ready) {
    ready = (async () => {
      await ensureTestDatabase(url);
      const adminUrl = new URL(url);
      adminUrl.pathname = '/postgres';
      const admin = createPool(adminUrl.toString(), { max: 1 });
      try {
        const session = await admin.connect();
        try {
          // Pools give up on a lock after 3s; the other workers' migrations can take longer.
          await session.query("SET lock_timeout = '60s'");
          await session.query("SELECT pg_advisory_lock(hashtext('tanduna-test-migrations'))");
          await migrate(ownerPoolFor(url));
        } finally {
          session.release(true); // closing the session drops the lock
        }
      } finally {
        await admin.end();
      }
      return ownerPoolFor(url);
    })();
    prepared.set(url, ready);
  }
  return ready;
}

/** Reads or arranges rows that the contract does not expose. */
export async function testQuery<Row = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<Row[]> {
  const result = await ownerPoolFor(requiredDatabaseUrl()).query(sql, params);
  return result.rows as Row[];
}

export async function countRows(table: string): Promise<number> {
  const [row] = await testQuery<{ n: number }>(`SELECT count(*)::int AS n FROM ${quoteIdent(table)}`);
  return row!.n;
}

/** Saves one row, given with the camelCase names the domain types use. */
export async function insertTestRow(table: string, record: object): Promise<void> {
  const row = Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), value]),
  );
  const columns = Object.keys(row).map(quoteIdent).join(', ');
  await testQuery(
    `INSERT INTO ${quoteIdent(table)} (${columns}) SELECT ${columns} FROM jsonb_populate_record(NULL::${quoteIdent(table)}, $1::jsonb)`,
    [JSON.stringify(row)],
  );
}

let connectedRepositories = 0;

/** Connects a GitHub repository to a project, as the connection flow saves it, without calling GitHub. */
export async function connectTestRepository(projectId: string, connectedByUserId: string, id = `repo_${projectId}`): Promise<string> {
  const number = (connectedRepositories += 1);
  await insertTestRow('repositories', {
    id, projectId, provider: 'github', installationId: 1, providerRepositoryId: String(900_000 + number),
    repositoryNodeId: `R_${number}`, ownerProviderId: '7', ownerNodeId: 'U_7', ownerLogin: 'octo', name: `fixture-${number}`,
    fullName: `octo/fixture-${number}`, htmlUrl: `https://github.com/octo/fixture-${number}`, defaultBranch: 'main', visibility: 'PUBLIC',
    licenseKey: 'mit', licenseName: 'MIT', licenseSpdx: 'MIT', licenseHtmlUrl: null, licensePath: 'LICENSE',
    connectedByUserId, createdAt: 1, refreshedAt: 1,
  });
  return id;
}

/** Every saved row, to show that a read changed nothing. */
export async function storeSnapshot(): Promise<Record<string, unknown[]>> {
  const snapshot: Record<string, unknown[]> = {};
  const tables = await testQuery<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1::text[]) ORDER BY tablename",
    [[...TENANT_TABLES]],
  );
  for (const { tablename } of tables) {
    snapshot[tablename] = await testQuery(`SELECT to_jsonb(t) AS row FROM ${quoteIdent(tablename)} t ORDER BY to_jsonb(t)::text`);
  }
  return snapshot;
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

/** An app on the test database, emptied first. */
export async function createTestApp(options: CreateTestAppOptions = {}): Promise<TestApp> {
  const ownerUrl = requiredDatabaseUrl();
  await resetPgTables(await prepareTestDatabase(ownerUrl));
  return new PgApp({
    pool: appPoolFor(ownerUrl),
    servicePool: servicePoolFor(ownerUrl),
    adapters: options.adapters ?? defaultAdapters(),
  });
}

export async function createSeededTestApp(options: CreateTestAppOptions = {}): Promise<TestApp> {
  // Without repositories: a test that publishes connects its own (connectTestRepository).
  return seedApp(await createTestApp(options), { connectRepositories: false });
}

export async function resetTestApp(_app: AppContract): Promise<void> {
  await resetPgTables(ownerPoolFor(requiredDatabaseUrl()));
}

export function ownerTestPool(): Pool | undefined {
  const url = process.env.TEST_PG_URL ?? process.env.DATABASE_URL;
  if (!url) return undefined;
  return ownerPools.get(url);
}
