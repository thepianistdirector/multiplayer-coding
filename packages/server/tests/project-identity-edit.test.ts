import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { PgApp } from '../src/pg/app.js';
import type { ProjectIdentitySnapshot } from '../src/project-identity.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

// #158: a maintainer corrects a project's name and tagline; nothing else about the project changes.
const OLD = { name: 'Identity fixture', tagline: 'Zebracorn tagline cut off mid-wo' };
const NEW = { name: 'Identity fixture lab', tagline: 'A corrected tagline that ends where it should' };

async function setRole(app: TestApp, projectId: string, userId: string, role: string) {
  if (app instanceof MultiplayerApp) app.db.projectMembers.push({ projectId, userId, role: role as never, sponsored: false, createdAt: 1 });
  else await ownerTestPool()!.query('INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,$2,$3,false,1)', [projectId, userId, role]);
}
async function identity(app: TestApp, slug: string, viewer: string | null): Promise<ProjectIdentitySnapshot> {
  const project = await app.getPublicProject(slug, viewer);
  return { name: project.name, tagline: project.tagline };
}

describe('project name and tagline edits', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'admin', 'maintainer', 'platform', 'orgadmin', 'outsider'])
      await app.createSeedUser({ id, email: `${id}@identity.test`, username: `identity_${id}`, displayName: id, password: 'password123' });
    const project = await app.createSeedProject('owner', { ...OLD, slug: 'identity-fixture', descriptionMarkdown: 'Body', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: 'MIT' });
    projectId = project.id;
    await setRole(app, projectId, 'admin', 'ADMIN');
    await setRole(app, projectId, 'maintainer', 'MAINTAINER');
    if (app instanceof MultiplayerApp) app.db.users.find((row) => row.id === 'platform')!.isPlatformAdmin = true;
    else await ownerTestPool()!.query("UPDATE users SET is_platform_admin=true WHERE id='platform'");
  });

  it('saves the new name and tagline for readers, keeps the slug and stops matching the old tagline', async () => {
    expect(await app.canEditProjectIdentity('owner', 'identity-fixture')).toBe(true);
    const saved = await app.updateProjectIdentity('owner', 'identity-fixture', { expected: OLD, content: NEW });
    expect({ name: saved.name, tagline: saved.tagline, slug: saved.slug }).toEqual({ ...NEW, slug: 'identity-fixture' });
    expect(await identity(app, 'identity-fixture', null)).toEqual(NEW);
    const found = (query: string) => app.searchProjects(null, query).then((rows) => rows.map((row) => row.slug));
    expect(await found('ends where it should')).toContain('identity-fixture');
    expect(await found('Zebracorn')).not.toContain('identity-fixture');
    // A second save starts from the committed values.
    const next = { ...NEW, tagline: 'Second correction' };
    await app.updateProjectIdentity('admin', 'identity-fixture', { expected: NEW, content: next });
    expect(await identity(app, 'identity-fixture', null)).toEqual(next);
  });

  it('lets project owners and admins edit, and refuses maintainers and platform admins without a role', async () => {
    expect(await app.canEditProjectIdentity('admin', 'identity-fixture')).toBe(true);
    for (const actor of ['maintainer', 'platform']) {
      expect(await app.canEditProjectIdentity(actor, 'identity-fixture')).toBe(false);
      await expect(app.updateProjectIdentity(actor, 'identity-fixture', { expected: OLD, content: NEW })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(await identity(app, 'identity-fixture', null)).toEqual(OLD);
  });

  it('refuses a stale snapshot and lets exactly one of two competing saves win', async () => {
    const results = await Promise.allSettled([
      app.updateProjectIdentity('owner', 'identity-fixture', { expected: OLD, content: NEW }),
      app.updateProjectIdentity('admin', 'identity-fixture', { expected: OLD, content: { ...NEW, name: 'Other tab' } }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } });
    const current = await identity(app, 'identity-fixture', null);
    await expect(app.updateProjectIdentity('owner', 'identity-fixture', { expected: OLD, content: { ...NEW, tagline: 'Stale' } })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await identity(app, 'identity-fixture', null)).toEqual(current);
  });

  it('applies one set of text rules on both stores', async () => {
    const fox = '\u{1F98A}';
    await app.updateProjectIdentity('owner', 'identity-fixture', { expected: OLD, content: { name: fox.repeat(200), tagline: 'x'.repeat(500) } });
    const accepted = { name: fox.repeat(200), tagline: 'x'.repeat(500) };
    expect(await identity(app, 'identity-fixture', null)).toEqual(accepted);
    const refused: ProjectIdentitySnapshot[] = [
      { ...NEW, name: fox.repeat(201) },
      { ...NEW, tagline: 'x'.repeat(501) },
      { ...NEW, name: ' \t\u00a0\u3000' },
      { ...NEW, name: '\u200b' },
      { ...NEW, tagline: ' \u200b\u200d\u2060\ufeff\u00ad ' },
      { ...NEW, name: '\b' },
      ...['\v', '\f', '\u007f', '\u001b', '\u009f'].map((ctl) => ({ ...NEW, tagline: `Has${ctl}control` })),
      { ...NEW, tagline: 'Cut\0here' },
      { ...NEW, tagline: 'Lone \ud800 surrogate' },
      ...['\r', '\n', '\u0085', '\u2028', '\u2029'].map((brk) => ({ ...NEW, tagline: `Two${brk}lines` })),
    ];
    for (const content of refused)
      await expect(app.updateProjectIdentity('owner', 'identity-fixture', { expected: accepted, content }), JSON.stringify(content)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.updateProjectIdentity('owner', 'identity-fixture', { expected: { ...accepted, tagline: 'a\0b' }, content: NEW })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await identity(app, 'identity-fixture', null)).toEqual(accepted);
    const joined = { name: '\u{1F468}\u200d\u{1F469}', tagline: 'Zero-width joiners inside visible text' };
    await app.updateProjectIdentity('owner', 'identity-fixture', { expected: accepted, content: joined });
    expect(await identity(app, 'identity-fixture', null)).toEqual(joined);
  });

  it('matches a saved legacy value with a line break exactly', async () => {
    const legacy = { name: OLD.name, tagline: 'Old\ntagline' };
    if (app instanceof MultiplayerApp) app.db.projects.find((row) => row.id === projectId)!.tagline = legacy.tagline;
    else await ownerTestPool()!.query('UPDATE projects SET tagline=$2 WHERE id=$1', [projectId, legacy.tagline]);
    await app.updateProjectIdentity('owner', 'identity-fixture', { expected: legacy, content: NEW });
    expect(await identity(app, 'identity-fixture', null)).toEqual(NEW);
  });

  it('lets the owning organization admin edit a private project and hides it from another organization admin', async () => {
    const org = await app.createOrganization('orgadmin', { name: 'Identity Org', slug: 'identity-org' });
    await app.createOrganization('outsider', { name: 'Other Org', slug: 'identity-other' });
    // Created by the org admin, then handed to 'owner' so the org admin holds no project membership.
    const hidden = await app.createSeedProject('orgadmin', { ...OLD, slug: 'identity-private', descriptionMarkdown: 'Body', visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL', organizationId: org.id });
    if (app instanceof MultiplayerApp) app.db.projectMembers = app.db.projectMembers.filter((row) => !(row.projectId === hidden.id && row.userId === 'orgadmin'));
    else await ownerTestPool()!.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='orgadmin'", [hidden.id]);
    await setRole(app, hidden.id, 'owner', 'OWNER');

    await app.updateProjectIdentity('orgadmin', 'identity-private', { expected: OLD, content: NEW });
    expect(await identity(app, 'identity-private', 'owner')).toEqual(NEW);

    await expect(app.updateProjectIdentity('outsider', 'identity-private', { expected: NEW, content: OLD })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.updateProjectIdentity('outsider', 'no-such-project', { expected: NEW, content: OLD })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    if (app instanceof PgApp) {
      // A direct app_user call answers a hidden project exactly like a missing one: no rows, no error.
      const client = await app.pool.connect();
      try {
        for (const id of [hidden.id, 'prj_missing']) {
          await client.query('BEGIN');
          await client.query("SELECT set_config('app.user_id','outsider',true)");
          const rows = await client.query('SELECT id FROM public.update_project_identity_guarded($1, $2::jsonb, $3::jsonb)', [id, JSON.stringify(NEW), JSON.stringify(OLD)]);
          expect(rows.rowCount, id).toBe(0);
          await client.query('ROLLBACK');
        }
        // A direct call cannot store a control character the app would refuse (C0 and C1).
        for (const content of [{ name: '\b', tagline: 'Fine' }, { name: 'Fine', tagline: 'Has\u009fcontrol' }]) {
          await client.query('BEGIN');
          await client.query("SELECT set_config('app.user_id','owner',true)");
          await expect(client.query('SELECT id FROM public.update_project_identity_guarded($1, $2::jsonb, $3::jsonb)', [projectId, JSON.stringify(OLD), JSON.stringify(content)]), content.name).rejects.toMatchObject({ code: '22023' });
          await client.query('ROLLBACK');
        }
      } finally {
        client.release();
      }
    }
    expect(await identity(app, 'identity-private', 'owner')).toEqual(NEW);
  });
});
