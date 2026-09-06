import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  appDatabaseUrl,
  createPool,
  createServicePool,
  migrate,
  migrationsDir,
} from '@multiplayer/db';
import { PgApp } from '../../src/pg/app.js';
import { withActor } from '../../src/pg/client.js';
import { ensureTestDatabase, requiredDatabaseUrl } from '../helpers/test-app.js';
import { openPgHarness, resetHarness, insertUser, PG_ENABLED, type PgHarness } from './harness.js';
describe.skipIf(!PG_ENABLED)('organization metadata guarded persistence', () => {
  let h: PgHarness;
  beforeAll(async () => {
    h = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(h);
    await insertUser(h.owner, { id: 'owner', username: 'orgowner', email: 'owner@org.test' });
    await insertUser(h.owner, { id: 'other', username: 'orgother', email: 'other@org.test' });
    await h.app.createOrganization('owner', { name: 'Original', slug: 'org-fixture' });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('keeps direct organization writes revoked and binds the guarded write to the actual owner', async () => {
    expect(
      (
        await h.owner.query(
          "SELECT has_table_privilege('app_user','organizations','UPDATE') AS broad, has_function_privilege('app_service','update_organization_details_guarded(text,jsonb,jsonb)','EXECUTE') AS service",
        )
      ).rows[0],
    ).toEqual({ broad: false, service: false });
    await expect(
      withActor(h.app.pool, 'owner', (tx) =>
        tx.query("UPDATE organizations SET name='Bad' WHERE slug='org-fixture'"),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      withActor(h.app.pool, 'other', (tx) =>
        tx.query("SELECT * FROM update_organization_details_guarded('org-fixture',$1::jsonb)", [
          JSON.stringify({ name: 'Wrong' }),
        ]),
      ),
    ).rejects.toMatchObject({ code: 'P0002' });
    await expect(
      withActor(h.app.pool, 'owner', (tx) =>
        tx.query("SELECT * FROM update_organization_details_guarded('org-fixture',$1::jsonb)", [
          JSON.stringify({ name: 'Wrong', billingAccountId: 'replacement' }),
        ]),
      ),
    ).rejects.toMatchObject({ code: '22023' });
    expect(await h.app.getOrganization('org-fixture', 'owner')).toMatchObject({ name: 'Original' });
  });
  it('rolls back a completed guarded write when the transaction cannot return successfully', async () => {
    const before = await h.app.getOrganization('org-fixture', 'owner');
    let attempted = false;
    const pool = {
      connect: async () => {
        const client = await h.app.pool.connect();
        return new Proxy(client, {
          get(target, key) {
            if (key === 'query')
              return async (...args: Parameters<typeof client.query>) => {
                const result = await client.query(...args);
                if (String(args[0]).includes('update_organization_details_guarded')) {
                  attempted = true;
                  throw new Error('Synthetic result failure');
                }
                return result;
              };
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
    } as unknown as Pool;
    const app = new PgApp({ pool, servicePool: h.app.servicePool, adapters: h.app.adapters });
    await expect(
      app.updateOrganizationDetails('owner', 'org-fixture', {
        name: 'Must roll back',
        description: 'Also rollback',
        websiteUrl: 'https://example.test',
      }),
    ).rejects.toThrow('Synthetic result failure');
    expect(attempted).toBe(true);
    expect(await h.app.getOrganization('org-fixture', 'owner')).toEqual(before);
  });
  it('upgrades populated organizations without changing identities, associations, helper contracts or grants', async () => {
    const target = new URL(requiredDatabaseUrl());
    // Use the configured local PostgreSQL service, including GitHub's localhost:5432.
    // The generated database below must still be empty; remote hosts remain refused.
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(target.hostname);
    expect(['postgres:', 'postgresql:']).toContain(target.protocol);
    target.pathname = `/tanduna_t068_upgrade_${process.pid}`;
    const url = await ensureTestDatabase(target.toString()),
      owner = createPool(url);
    try {
      expect(
        (await owner.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'"))
          .rows[0].n,
      ).toBe(0);
      await owner.query(
        'CREATE TABLE _migrations(id text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())',
      );
      for (const file of (await readdir(migrationsDir()))
        .filter((f) => f.endsWith('.sql') && f < '0048')
        .sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), file), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES($1)', [file]);
      }
      await insertUser(owner, { id: 'legacy', username: 'legacyorg', email: 'legacy@org.test' });
      const pool = createPool(appDatabaseUrl(url));
      const servicePool = createServicePool(url);
      try {
        const app = new PgApp({ pool, servicePool, adapters: h.app.adapters });
        const old = await app.createOrganization('legacy', {
          name: '  Legacy authored name  ',
          slug: 'legacy-org',
        });
        const project = await app.createSeedProject('legacy', {
          name: 'Legacy public project',
          slug: 'legacy-public',
          tagline: 'Legacy',
          descriptionMarkdown: 'Authored',
          visibility: 'PUBLIC',
          kind: 'OPEN_SOURCE',
          organizationId: old.id,
        });
        const orgs = (await owner.query('SELECT * FROM organizations ORDER BY id')).rows;
        const members = (
          await owner.query('SELECT * FROM org_members ORDER BY organization_id,user_id')
        ).rows;
        const projects = (await owner.query('SELECT * FROM projects ORDER BY id')).rows;
        const beforeFunctions = (
          await owner.query(
            "SELECT oid::regprocedure::text identity, pg_get_functiondef(oid) definition FROM pg_proc WHERE proname IN ('lookup_organization_by_slug','create_organization_guarded') ORDER BY proname",
          )
        ).rows;
        await migrate(owner);
        await migrate(owner);
        expect(
          (
            await owner.query(
              'SELECT id,slug,name,billing_account_id,created_at FROM organizations ORDER BY id',
            )
          ).rows,
        ).toEqual(orgs);
        expect(
          (await owner.query('SELECT * FROM org_members ORDER BY organization_id,user_id')).rows,
        ).toEqual(members);
        expect((await owner.query('SELECT * FROM projects ORDER BY id')).rows).toEqual(projects);
        expect(
          (
            await owner.query(
              "SELECT oid::regprocedure::text identity, pg_get_functiondef(oid) definition FROM pg_proc WHERE proname IN ('lookup_organization_by_slug','create_organization_guarded') ORDER BY proname",
            )
          ).rows,
        ).toEqual(beforeFunctions);
        expect(await app.getOrganization('legacy-org', null)).toEqual(old);
        const changed = await app.updateOrganizationDetails(
          'legacy',
          'legacy-org',
          { description: 'New\n\nmetadata', websiteUrl: 'https://example.test' },
          { description: '', websiteUrl: null },
        );
        expect(changed).toEqual({
          ...old,
          description: 'New\n\nmetadata',
          websiteUrl: 'https://example.test/',
        });
        expect(await app.listOrganizationProjects(old.id, 'legacy')).toEqual([project]);
        expect(
          await app.createOrganization('legacy', { name: 'New after upgrade', slug: 'new-after' }),
        ).toMatchObject({ description: '', websiteUrl: null });
        expect(
          (
            await owner.query(
              "SELECT count(*)::int n FROM _migrations WHERE id='0048_organization_details.sql'",
            )
          ).rows[0].n,
        ).toBe(1);
        expect(
          (
            await owner.query(
              "SELECT has_table_privilege('app_user','organizations','UPDATE') broad",
            )
          ).rows[0].broad,
        ).toBe(false);
      } finally {
        await pool.end();
        await servicePool.end();
      }
    } finally {
      await owner.end();
    }
  });
});
