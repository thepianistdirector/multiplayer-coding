import { appDatabaseUrl, createPool, createServicePool, migrate } from '@multiplayer/db';
import type { Pool } from 'pg';
import { hashPassword } from '../../src/app.js';
import { PgApp } from '../../src/pg/app.js';
import {
  ensureTestDatabase,
  requiredDatabaseUrl,
  resetPgTables,
} from '../helpers/test-app.js';

export const PG_ENABLED = process.env.TEST_PG === '1';

export interface PgHarness {
  owner: Pool;
  app: PgApp;
  close(): Promise<void>;
}

let preparedUrl: Promise<string> | undefined;

async function preparedDatabaseUrl(): Promise<string> {
  preparedUrl ??= (async () => {
    const url = await ensureTestDatabase(requiredDatabaseUrl());
    const boot = createPool(url);
    try {
      await migrate(boot);
    } finally {
      await boot.end();
    }
    return url;
  })();
  return preparedUrl;
}

export async function openPgHarness(): Promise<PgHarness> {
  const url = await preparedDatabaseUrl();
  // Four, not the default ten. Hygiene, not a fix: the comment here used to say the suite
  // runs files in parallel and could therefore exhaust the server's connection limit, which
  // is not true of a Postgres run — vitest.config.ts sets `fileParallelism: !pg`, so files
  // execute one at a time. Two reviewers checked that independently. Four is well above what
  // a single file needs, and it is what would keep a future parallel run under the limit.
  const owner = createPool(url, { max: 4 });
  const appPool = createPool(appDatabaseUrl(url), { max: 4 });
  const servicePool = createServicePool(url, { max: 4 });
  return {
    owner,
    app: new PgApp({ pool: appPool, servicePool }),
    async close() {
      await appPool.end();
      await servicePool.end();
      await owner.end();
    },
  };
}

export async function resetHarness(harness: PgHarness): Promise<void> {
  await resetPgTables(harness.owner);
}

export async function insertUser(
  owner: Pool,
  input: {
    id: string;
    email: string;
    username: string;
    displayName?: string;
    password?: string;
    isPlatformAdmin?: boolean;
    isJamHost?: boolean;
  },
): Promise<void> {
  await owner.query(
    `INSERT INTO users (
       id, email, username, display_name, password_hash, bio, locale,
       is_platform_admin, is_jam_host, created_at
     ) VALUES ($1, $2, $3, $4, $5, '', 'en', $6, $7, $8)`,
    [
      input.id,
      input.email,
      input.username,
      input.displayName ?? input.username,
      hashPassword(input.password ?? 'password123'),
      input.isPlatformAdmin === true,
      input.isJamHost === true,
      Date.now(),
    ],
  );
}

export function projectInput(
  slug: string,
  over: Partial<{
    name: string;
    tagline: string;
    descriptionMarkdown: string;
    visibility: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
    kind: 'OPEN_SOURCE' | 'COMMUNITY_JAM' | 'PRIVATE_COMMERCIAL';
    organizationId: string | null;
    category: string;
  }> = {},
) {
  return {
    name: over.name ?? slug,
    slug,
    tagline: over.tagline ?? `${slug} tagline`,
    descriptionMarkdown: over.descriptionMarkdown ?? slug,
    visibility: over.visibility ?? 'PUBLIC',
    kind: over.kind ?? 'OPEN_SOURCE',
    ...(over.organizationId !== undefined ? { organizationId: over.organizationId } : {}),
    ...(over.category !== undefined ? { category: over.category } : {}),
  };
}
