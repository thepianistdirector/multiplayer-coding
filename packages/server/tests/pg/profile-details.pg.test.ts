import type { Pool } from 'pg';
import { PgApp } from '../../src/pg/app.js';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { appDatabaseUrl, createPool, migrate, migrationsDir } from '@multiplayer/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withActor } from '../../src/pg/client.js';
import { ensureTestDatabase, requiredDatabaseUrl } from '../helpers/test-app.js';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

const content = {
  displayName: 'New Ada',
  bio: 'First\r\n\n  Last  ',
  skills: [
    { id: 'one', name: 'Design' },
    { id: 'two', name: 'Testing' },
  ],
  links: [
    { id: 'a', label: '  Notes  ', url: 'https://EXAMPLE.TEST/notes' },
    { id: 'b', label: 'Work', url: 'http://example.test/work' },
  ],
};
describe.skipIf(!PG_ENABLED)('profile details pg', () => {
  let harness: PgHarness;
  beforeAll(async () => {
    harness = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    for (const [id, username] of [
      ['owner', 'ada'],
      ['other', 'other'],
    ])
      await insertUser(harness.owner, {
        id: id!,
        username: username!,
        email: `${username}@local.test`,
      });
  });
  afterAll(async () => {
    await harness?.close();
  });

  it('persists patch/reorder/clear and returns only the public projection in the transaction', async () => {
    await harness.app.createSeedProject(
      'owner',
      projectInput('private-profile', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    await harness.app.createSeedProject(
      'owner',
      projectInput('unlisted-profile', { visibility: 'UNLISTED' }),
    );
    await harness.app.createSeedProject('owner', projectInput('public-profile'));
    const before = (await harness.owner.query('SELECT * FROM users WHERE id=$1', ['owner']))
      .rows[0];
    expect(await harness.app.getPublicProfile('ada')).toMatchObject({ skills: [], links: [] });
    const saved = await harness.app.updateProfile('owner', content);
    expect(saved.bio).toBe(content.bio);
    expect(saved.skills).toEqual(content.skills);
    expect(saved.links[0]).toEqual({ ...content.links[0], url: 'https://example.test/notes' });
    expect(saved.projects.map((p) => p.slug)).toEqual(['public-profile']);
    expect(Object.keys(saved).sort()).toEqual([
      'bio',
      'displayName',
      'links',
      'projects',
      'skills',
      'username',
    ]);
    const reordered = await harness.app.updateProfile('owner', {
      skills: [...saved.skills].reverse(),
      links: [...saved.links].reverse(),
    });
    const bioOnly = await harness.app.updateProfile('owner', { bio: '' });
    expect(bioOnly).toEqual({ ...reordered, bio: '' });
    expect(await harness.app.getPublicProfile('ada')).toEqual(bioOnly);
    expect(await harness.app.updateProfile('owner', { skills: [] })).toEqual({
      ...bioOnly,
      skills: [],
    });
    const after = (await harness.owner.query('SELECT * FROM users WHERE id=$1', ['owner'])).rows[0];
    expect(after).toEqual({ ...before, display_name: content.displayName, bio: '' });
  });
  it('rejects invalid partial writes atomically and does not allow targeting another actor', async () => {
    const saved = await harness.app.updateProfile('owner', content);
    for (const input of [
      { bio: 'Changed', links: [{ id: 'x', label: 'X', url: 'javascript:alert(1)' }] },
      { userId: 'owner', bio: 'Bad' },
      { isPlatformAdmin: true },
      {
        links: [
          { id: 'x', label: 'X', url: 'https://example.test' },
          { id: 'x', label: 'Y', url: 'https://example.test/y' },
        ],
      },
    ]) {
      await expect(harness.app.updateProfile('other', input as never)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      expect(await harness.app.getPublicProfile('ada')).toEqual(saved);
    }
    await harness.app.updateProfile('other', { bio: 'Own bio' });
    expect(await harness.app.getPublicProfile('ada')).toEqual(saved);
    await expect(harness.app.updateProfile('missing', {})).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    const pool = createPool(appDatabaseUrl(requiredDatabaseUrl()));
    try {
      expect(
        await withActor(pool, 'other', (tx) =>
          tx.query("UPDATE profile_details SET skills='[]' WHERE user_id='owner'"),
        ),
      ).toMatchObject({ rowCount: 0 });
      await expect(
        withActor(pool, 'other', (tx) =>
          tx.query("INSERT INTO profile_details(user_id) VALUES ('owner')"),
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        withActor(pool, 'other', (tx) =>
          tx.query("UPDATE profile_details SET user_id='owner' WHERE user_id='other'"),
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        withActor(pool, null, (tx) =>
          tx.query("INSERT INTO profile_details(user_id) VALUES ('other')"),
        ),
      ).rejects.toMatchObject({ code: '42501' });
      const anonymous = await withActor(pool, null, (tx) =>
        tx.query("SELECT skills,links FROM profile_details WHERE user_id='owner'"),
      );
      expect(anonymous.rows[0]).toEqual({ skills: saved.skills, links: saved.links });
      const flags = await harness.owner.query(
        "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='profile_details'::regclass",
      );
      expect(flags.rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    } finally {
      await pool.end();
    }
  });
  it('serializes independent concurrent fields and rejects a malformed collection without SQL half-write', async () => {
    await Promise.all([
      harness.app.updateProfile('owner', { bio: 'Concurrent bio' }),
      harness.app.updateProfile('owner', { skills: content.skills }),
      harness.app.updateProfile('owner', { links: content.links }),
    ]);
    expect(await harness.app.getPublicProfile('ada')).toMatchObject({
      bio: 'Concurrent bio',
      skills: content.skills,
      links: [{ ...content.links[0], url: 'https://example.test/notes' }, content.links[1]],
    });
    await expect(
      harness.owner.query("UPDATE profile_details SET skills='{}' WHERE user_id='owner'"),
    ).rejects.toMatchObject({ code: '23514' });
  });
  it('rolls back the user change if the details write fails inside the transaction', async () => {
    const saved = await harness.app.updateProfile('owner', content);
    const pool = createPool(appDatabaseUrl(requiredDatabaseUrl()));
    let detailsWriteAttempted = false;
    const failingPool = {
      connect: async () => {
        const client = await pool.connect();
        return new Proxy(client, {
          get(target, key) {
            if (key === 'query')
              return (sql: string, values?: unknown[]) => {
                if (sql.includes('INSERT INTO profile_details')) {
                  detailsWriteAttempted = true;
                  throw new Error('fixture storage unavailable');
                }
                return target.query(sql, values);
              };
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
    } as unknown as Pool;
    const app = new PgApp({
      pool: failingPool,
      servicePool: failingPool,
      adapters: harness.app.adapters,
    });
    try {
      await expect(
        app.updateProfile('owner', {
          displayName: 'Must roll back',
          bio: 'Must also roll back',
          skills: [],
        }),
      ).rejects.toThrow('fixture storage unavailable');
      expect(detailsWriteAttempted).toBe(true);
      expect(await harness.app.getPublicProfile('ada')).toEqual(saved);
    } finally {
      await pool.end();
    }
  });

  it('rejects stale text and item order under the user lock without any partial write', async () => {
    const first = await harness.app.updateProfile('owner', content);
    const latest = await harness.app.updateProfile(
      'owner',
      { bio: 'Newer bio', links: [...first.links].reverse() },
      { bio: first.bio, links: first.links },
    );
    await expect(
      harness.app.updateProfile(
        'owner',
        { bio: 'Stale', skills: [] },
        { bio: first.bio, skills: first.skills },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      harness.app.updateProfile('owner', { links: [] }, { links: first.links }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await harness.app.getPublicProfile('ada')).toEqual(latest);
    const wrong = { bio: latest.bio, displayName: latest.displayName };
    await expect(
      harness.app.updateProfile('owner', { bio: 'No write' }, wrong),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await harness.app.getPublicProfile('ada')).toEqual(latest);
  });

  it('accepts independent expected-field patches and rejects one concurrent stale same-field save', async () => {
    await Promise.all([
      harness.app.updateProfile('owner', { bio: 'Concurrent bio' }, { bio: '' }),
      harness.app.updateProfile('owner', { links: content.links }, { links: [] }),
    ]);
    expect(await harness.app.getPublicProfile('ada')).toMatchObject({
      bio: 'Concurrent bio',
      links: [{ ...content.links[0], url: 'https://example.test/notes' }, content.links[1]],
    });
    // Canonical expected URL comparison accepts the captured spelling of the original input.
    await harness.app.updateProfile('owner', { links: [] }, { links: content.links });
    const raced = await Promise.allSettled([
      harness.app.updateProfile('owner', { bio: 'One' }, { bio: 'Concurrent bio' }),
      harness.app.updateProfile('owner', { bio: 'Two' }, { bio: 'Concurrent bio' }),
    ]);
    expect(raced.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(raced.filter((r) => r.status === 'rejected')).toMatchObject([
      { status: 'rejected', reason: { code: 'CONFLICT' } },
    ]);
    expect(['One', 'Two']).toContain((await harness.app.getPublicProfile('ada')).bio);
  });

  it('repairs legacy empty and overlong text without applying new-write limits to expected values', async () => {
    await harness.owner.query(
      "UPDATE users SET display_name='', bio=repeat('B',4001) WHERE id='owner'",
    );
    const old = await harness.app.getPublicProfile('ada');
    expect(
      await harness.app.updateProfile(
        'owner',
        { displayName: 'Repaired', bio: 'Short' },
        { displayName: old.displayName, bio: old.bio },
      ),
    ).toMatchObject({ displayName: 'Repaired', bio: 'Short' });
    await harness.owner.query("UPDATE users SET display_name=repeat('N',101) WHERE id='owner'");
    expect(
      (
        await harness.app.updateProfile(
          'owner',
          { displayName: 'Bounded' },
          { displayName: 'N'.repeat(101) },
        )
      ).displayName,
    ).toBe('Bounded');
    await expect(
      harness.app.updateProfile('owner', { bio: 'B'.repeat(4001) }, { bio: 'Short' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect((await harness.app.getPublicProfile('ada')).bio).toBe('Short');
  });

  it('upgrades populated prior-schema users and preserves the existing public lookup contract', async () => {
    const target = new URL(requiredDatabaseUrl());
    // Dedicated, disposable local upgrade fixture, separate from all runtime databases.
    const name = `tanduna_t066_profile_upgrade_${process.pid}`;
    target.pathname = `/${name}`;
    const url = await ensureTestDatabase(target.toString());
    const owner = createPool(url);
    try {
      expect(
        (await owner.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'"))
          .rows[0].n,
      ).toBe(0);
      await owner.query(
        'CREATE TABLE _migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      for (const file of (await readdir(migrationsDir()))
        .filter((file) => file.endsWith('.sql') && file < '0046')
        .sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), file), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES ($1)', [file]);
      }
      await insertUser(owner, {
        id: 'preserved',
        username: 'preserved',
        email: 'preserved@local.test',
      });
      await owner.query("UPDATE users SET bio=E'Authored\\n\\ntext' WHERE id='preserved'");
      const before = (await owner.query('SELECT * FROM users')).rows;
      const lookup = (
        await owner.query(
          "SELECT pg_get_functiondef('lookup_public_profile(text)'::regprocedure) AS definition",
        )
      ).rows;
      await migrate(owner);
      await migrate(owner);
      expect((await owner.query('SELECT * FROM users')).rows).toEqual(before);
      expect(
        (
          await owner.query(
            "SELECT pg_get_functiondef('lookup_public_profile(text)'::regprocedure) AS definition",
          )
        ).rows,
      ).toEqual(lookup);
      expect((await owner.query('SELECT * FROM profile_details')).rows).toEqual([]);
      const appPool = createPool(appDatabaseUrl(url));
      try {
        const upgraded = new PgApp({
          pool: appPool,
          servicePool: appPool,
          adapters: harness.app.adapters,
        });
        expect(await upgraded.getPublicProfile('preserved')).toMatchObject({
          bio: 'Authored\n\ntext',
          skills: [],
          links: [],
        });
      } finally {
        await appPool.end();
      }
      expect(
        (
          await owner.query(
            "SELECT has_table_privilege('app_service','profile_details','SELECT') AS service_read, has_table_privilege('app_user','profile_details','DELETE') AS actor_delete",
          )
        ).rows[0],
      ).toEqual({ service_read: false, actor_delete: false });

      expect(
        (
          await owner.query(
            "SELECT count(*)::int AS n FROM _migrations WHERE id='0046_profile_details.sql'",
          )
        ).rows[0].n,
      ).toBe(1);
    } finally {
      await owner.end();
    }
  });
});
