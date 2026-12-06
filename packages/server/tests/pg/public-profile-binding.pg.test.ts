import { appDatabaseUrl, createPool } from '@multiplayer/db';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PgApp } from '../../src/pg/app.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

describe.skipIf(!PG_ENABLED)('public profile identity binding, native PostgreSQL', () => {
  let harness: PgHarness;
  beforeAll(async () => {
    harness = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    for (const [id, username] of [
      ['original', 'savedhandle'],
      ['replacement', 'otherhandle'],
    ]) {
      await insertUser(harness.owner, {
        id: id!,
        username: username!,
        email: `${id}@local.test`,
        displayName: id!,
      });
    }
  });
  afterAll(async () => {
    await harness?.close();
  });

  async function reassign() {
    // Model the post-recovery claim state with the dedicated fixture owner only.
    await harness.owner.query('UPDATE users SET username_claimed_at = NULL');
    const original = await harness.app.signIn('original@local.test', 'password123');
    const replacement = await harness.app.signIn('replacement@local.test', 'password123');
    await harness.app.claimUsername(original.token, 'newhandle');
    await harness.app.claimUsername(replacement.token, 'savedhandle');
  }

  it('preserves ordinary and same-identity profiles, rejecting other or unknown bindings', async () => {
    const profile = await harness.app.getPublicProfile('savedhandle');
    expect(await harness.app.getPublicProfile('savedhandle', 'original')).toEqual(profile);
    expect(Object.keys(profile).sort()).toEqual([
      'bio',
      'displayName',
      'links',
      'projects',
      'skills',
      'username',
    ]);
    for (const expectedId of ['replacement', 'missing', '', 'ORIGINAL']) {
      await expect(harness.app.getPublicProfile('savedhandle', expectedId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }
  });

  it('rejects the original saved binding after release and native claim by another identity', async () => {
    await reassign();
    await expect(harness.app.getPublicProfile('savedhandle', 'original')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await harness.app.getPublicProfile('savedhandle')).toMatchObject({
      displayName: 'replacement',
    });
    expect(await harness.app.getPublicProfile('savedhandle', 'replacement')).toMatchObject({
      displayName: 'replacement',
    });
    expect(await harness.app.getPublicProfile('newhandle', 'original')).toMatchObject({
      displayName: 'original',
    });
  });

  it('returns ordinary not-found for a deleted bound user or a missing username', async () => {
    await harness.owner.query("DELETE FROM users WHERE id = 'original'");
    for (const [username, userId] of [
      ['savedhandle', 'original'],
      ['absent', 'replacement'],
      ['otherhandle', 'original'],
    ]) {
      await expect(harness.app.getPublicProfile(username!, userId!)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }
  });

  it('does not re-resolve the username between binding validation and project ownership', async () => {
    await harness.app.createSeedProject('original', projectInput('original-project'));
    await harness.app.createSeedProject('replacement', projectInput('replacement-project'));
    const pool = createPool(appDatabaseUrl(requiredDatabaseUrl()));
    let lookupCount = 0;
    const pausedPool = {
      connect: async () => {
        const client = await pool.connect();
        return new Proxy(client, {
          get(target, key) {
            if (key === 'query')
              return async (sql: string, values?: unknown[]) => {
                const result = await target.query(sql, values);
                if (sql.includes('FROM lookup_public_profile(')) {
                  lookupCount++;
                  if (lookupCount === 1) await reassign();
                }
                return result;
              };
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
    } as unknown as Pool;
    const app = new PgApp({
      pool: pausedPool,
      servicePool: pausedPool,
      adapters: harness.app.adapters,
    });
    try {
      const profile = await app.getPublicProfile('savedhandle', 'original');
      expect(lookupCount).toBe(1);
      expect(profile).toMatchObject({ username: 'savedhandle', displayName: 'original' });
      expect(profile.projects.map((project) => project.slug)).toEqual(['original-project']);
      await expect(harness.app.getPublicProfile('savedhandle', 'original')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect(
        (await harness.app.getPublicProfile('savedhandle')).projects.map((project) => project.slug),
      ).toEqual(['replacement-project']);
    } finally {
      await pool.end();
    }
  });
});
