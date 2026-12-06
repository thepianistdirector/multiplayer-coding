import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { PgApp } from '../../src/pg/app.js';
import { createTestApp, ownerTestPool } from '../helpers/test-app.js';

describe.skipIf(process.env.TEST_PG !== '1')('organization public profile lookup boundary', () => {
  it('retains a visible member as unlinked when the public-profile lookup supplies no matching record', async () => {
    const original = (await createTestApp()) as PgApp;
    for (const id of ['owner', 'member'])
      await original.createSeedUser({
        id,
        username: 'verified_' + id,
        email: id + '@t069.local.test',
        displayName: 'Exact ' + id,
        password: 'synthetic-t069-password',
      });
    const org = await original.createOrganization('owner', {
      slug: 'profile-lookup',
      name: 'Lookup',
    });
    await ownerTestPool()!.query(
      "INSERT INTO org_members(organization_id,user_id,role) VALUES($1,'member','ORG_MEMBER')",
      [org.id],
    );
    const normal = await original.listOrganizationMembers(org.slug, 'owner');
    expect(normal.members.find((row) => row.userId === 'member')?.username).toBe('verified_member');
    expect((await original.getPublicProfile('verified_member')).displayName).toBe('Exact member');
    // Simulate one unavailable public lookup result, preserving actual PG membership visibility and transaction authority.
    let observed = false;
    const pool = {
      connect: async () => {
        const client = await original.pool.connect();
        return new Proxy(client, {
          get(target, key) {
            if (key === 'query')
              return async (query: string, values?: unknown[]) => {
                const result = await client.query(query, values);
                if (query.includes('lookup_public_profiles')) {
                  observed = true;
                  return {
                    ...result,
                    rows: result.rows.filter((row: { id: string }) => row.id !== 'member'),
                  };
                }
                return result;
              };
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
    } as unknown as Pool;
    const app = new PgApp({ pool, servicePool: original.servicePool, adapters: original.adapters });
    const view = await app.listOrganizationMembers(org.slug, 'owner');
    expect(observed).toBe(true);
    expect(view.members.find((row) => row.userId === 'member')).toEqual({
      userId: 'member',
      role: 'ORG_MEMBER',
      displayName: 'member',
      username: null,
    });
    expect(view.members.find((row) => row.userId === 'owner')).toEqual({
      userId: 'owner',
      role: 'ORG_OWNER',
      displayName: 'Exact owner',
      username: 'verified_owner',
    });
    expect(await original.listOrganizationMembers(org.slug, 'owner')).toEqual(normal);
  });
});
