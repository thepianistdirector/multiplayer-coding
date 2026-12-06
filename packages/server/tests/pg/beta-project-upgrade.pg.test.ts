import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appDatabaseUrl,
  createPool,
  createServicePool,
  migrate,
  migrationsDir,
} from '@multiplayer/db';
import { PgApp } from '../../src/pg/app.js';
import { ensureTestDatabase, requiredDatabaseUrl } from '../helpers/test-app.js';
import { insertUser, PG_ENABLED, projectInput } from './harness.js';

describe.skipIf(!PG_ENABLED)('beta project phase populated upgrade', () => {
  it('preserves every populated row and existing creation authority while changing only the beta count policy', async () => {
    const target = new URL(requiredDatabaseUrl());
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(target.hostname);
    target.pathname = `/tanduna_beta_upgrade_${process.pid}`;
    const url = await ensureTestDatabase(target.toString());
    const owner = createPool(url),
      pool = createPool(appDatabaseUrl(url)),
      servicePool = createServicePool(url);
    try {
      expect(
        (await owner.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'"))
          .rows[0].n,
      ).toBe(0);
      await owner.query(
        'CREATE TABLE _migrations(id text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())',
      );
      for (const file of (await readdir(migrationsDir()))
        .filter((f) => f.endsWith('.sql') && f < '0049')
        .sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), file), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES($1)', [file]);
      }
      await insertUser(owner, {
        id: 'legacy-beta',
        username: 'legacybeta',
        email: 'legacy-beta@local.test',
      });
      const app = new PgApp({ pool, servicePool });
      for (const visibility of ['PRIVATE', 'UNLISTED', 'PUBLIC'] as const)
        await app.createSeedProject(
          'legacy-beta',
          projectInput('legacy-' + visibility.toLowerCase(), { visibility }),
        );
      await expect(
        app.createSeedProject(
          'legacy-beta',
          projectInput('fourth-private', { visibility: 'PRIVATE' }),
        ),
      ).rejects.toThrow(/owned.*project/);
      const tables = [
        'users',
        'organizations',
        'org_members',
        'projects',
        'project_members',
        'credit_accounts',
        'channels',
        'audit_log',
        'entitlement_grants',
      ];
      const before = Object.fromEntries(
        await Promise.all(
          tables.map(async (table) => [
            table,
            (
              await owner.query(
                `SELECT to_jsonb(t) AS row FROM public.${table} t ORDER BY to_jsonb(t)::text`,
              )
            ).rows,
          ]),
        ),
      );
      const guard =
        "SELECT p.proowner,p.proacl,p.prosecdef,p.proconfig,pg_get_function_identity_arguments(p.oid) args FROM pg_proc p WHERE p.proname='create_project_guarded'";
      const authority = (await owner.query(guard)).rows;
      await migrate(owner);
      await migrate(owner);
      for (const table of tables) {
        // migrate() also applies 0051. These projects have no messages, so the
        // newly added membership baseline must be zero. Every existing field
        // and row still participates in the exact preservation comparison.
        const expected = table === 'project_members'
          ? before[table].map((entry: { row: Record<string, unknown> }) => ({
              ...entry,
              row: { ...entry.row, message_join_position: 0 },
            }))
          : before[table];
        expect(
          (
            await owner.query(
              `SELECT to_jsonb(t) AS row FROM public.${table} t ORDER BY to_jsonb(t)::text`,
            )
          ).rows,
        ).toEqual(expected);
      }
      expect((await owner.query(guard)).rows).toEqual(authority);
      expect(
        (
          await owner.query(
            "SELECT project_pricing_phase() phase, has_function_privilege('app_user','create_project_guarded(text,text,text,text,text,text,text,text,text,text,text,text,text[],text)','EXECUTE') actor_create, has_function_privilege('app_service','create_project_guarded(text,text,text,text,text,text,text,text,text,text,text,text,text[],text)','EXECUTE') service_create",
          )
        ).rows[0],
      ).toEqual({ phase: 'BETA', actor_create: false, service_create: true });
      expect(
        await app.createSeedProject(
          'legacy-beta',
          projectInput('fourth-private', { visibility: 'PRIVATE' }),
        ),
      ).toMatchObject({ betaFree: false });
      expect(
        (
          await owner.query(
            "SELECT count(*)::int n FROM _migrations WHERE id='0049_beta_unlimited_projects.sql'",
          )
        ).rows[0].n,
      ).toBe(1);
    } finally {
      await pool.end();
      await servicePool.end();
      await owner.end();
    }
  });
});
