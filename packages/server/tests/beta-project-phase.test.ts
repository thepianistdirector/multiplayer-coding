import { afterEach, describe, expect, it, vi } from 'vitest';
import * as domain from '@multiplayer/domain';
import { createTestApp, ownerTestPool, resetTestApp, type TestApp } from './helpers/test-app.js';
import { withActor, withService } from '../src/pg/client.js';
import { PgApp } from '../src/pg/app.js';

async function phase(value: 'BETA' | 'AFTER_BETA') {
  if (process.env.TEST_PG === '1') {
    await ownerTestPool()!.query(
      `CREATE OR REPLACE FUNCTION public.project_pricing_phase() RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$ SELECT '${value}'::text $$`,
    );
  } else vi.spyOn(domain, 'getProjectPricingPhase').mockReturnValue(value);
}
const input = (slug: string, visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED' = 'PRIVATE') => ({
  name: slug,
  slug,
  tagline: 'Local fixture',
  descriptionMarkdown: 'Exact authored text',
  visibility,
  kind: visibility === 'PUBLIC' ? ('OPEN_SOURCE' as const) : ('PRIVATE_COMMERCIAL' as const),
});

describe('deployment-owned project phase', () => {
  let app: TestApp;
  afterEach(async () => {
    if (app) {
      await phase('BETA');
      await resetTestApp(app);
    }
    vi.restoreAllMocks();
  });
  it('retains paid quota, recovers on beta restoration, and never retroactively grandfathers private projects', async () => {
    app = await createTestApp();
    await app.createSeedUser({
      id: 'phase-owner',
      username: 'phaseowner',
      displayName: 'Owner',
      email: 'phase@local.test',
      password: 'local-password',
    });
    const grandfathered = await app.createSeedProject(
      'phase-owner',
      input('beta-public', 'PUBLIC'),
    );
    const privateBeta = await app.createSeedProject('phase-owner', input('beta-private'));
    await phase('AFTER_BETA');
    await app.createSeedProject('phase-owner', input('paid-private'));
    for (const visibility of ['PRIVATE', 'UNLISTED'] as const) {
      await expect(
        app.createSeedProject('phase-owner', input('denied-' + visibility, visibility)),
      ).rejects.toThrow(/owned.*project/);
      expect(
        (await app.searchProjects('phase-owner')).some((p) => p.slug === 'denied-' + visibility),
      ).toBe(false);
    }
    const publicAfter = await app.createSeedProject('phase-owner', input('after-public', 'PUBLIC'));
    expect(publicAfter.betaFree).toBe(false);
    expect(await app.getPublicProject(grandfathered.slug, 'phase-owner')).toEqual(grandfathered);
    expect(await app.getPublicProject(privateBeta.slug, 'phase-owner')).toEqual(privateBeta);
    expect(privateBeta.betaFree).toBe(false);
    await phase('BETA');
    expect(await app.createSeedProject('phase-owner', input('denied-PRIVATE'))).toMatchObject({
      betaFree: false,
    });
    expect(
      await app.createSeedProject('phase-owner', input('denied-UNLISTED', 'UNLISTED')),
    ).toMatchObject({ betaFree: false });
    expect((await app.searchProjects('phase-owner')).length).toBe(6);
  });
  it.skipIf(process.env.TEST_PG !== '1')(
    'keeps phase owned by the operator and ignores caller GUCs',
    async () => {
      app = await createTestApp();
      const pg = app as PgApp;
      await app.createSeedUser({
        id: 'phase-owner',
        username: 'phaseowner',
        displayName: 'Owner',
        email: 'phase@local.test',
        password: 'local-password',
      });
      expect(
        (
          await ownerTestPool()!.query(
            "SELECT r.rolname AS owner, p.prosecdef, p.proconfig FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='public.project_pricing_phase()'::regprocedure",
          )
        ).rows[0],
      ).toMatchObject({
        owner: 'postgres',
        prosecdef: false,
        proconfig: ['search_path=pg_catalog, public, pg_temp'],
      });
      await expect(
        withActor(pg.pool, 'phase-owner', (tx) =>
          tx.query(
            "CREATE OR REPLACE FUNCTION public.project_pricing_phase() RETURNS text LANGUAGE sql AS $$ SELECT 'BETA'::text $$",
          ),
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await phase('AFTER_BETA');
      for (let n = 0; n < 3; n++) await app.createSeedProject('phase-owner', input('paid-' + n));
      await withService(pg.servicePool, 'phase-owner', async (tx) => {
        await tx.query(
          "SELECT set_config('app.project_pricing_phase','BETA',true), set_config('app.beta_mode','true',true)",
        );
        expect(
          (await tx.query('SELECT public.project_pricing_phase() AS phase')).rows[0].phase,
        ).toBe('AFTER_BETA');
        await expect(
          tx.query(
            "SELECT * FROM public.create_project_guarded('spoof',NULL,'spoof','Spoof','t','d','PRIVATE','PRIVATE_COMMERCIAL',NULL,'tools','phase-owner','spoof-credit',ARRAY['a','b','c','d'],'spoof-audit')",
          ),
        ).rejects.toMatchObject({ code: 'P0001' });
      });
      expect((await app.searchProjects('phase-owner')).length).toBe(3);
    },
  );
});
