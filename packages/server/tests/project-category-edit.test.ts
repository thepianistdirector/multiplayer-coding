import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { PgApp } from '../src/pg/app.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

// #162: a maintainer changes an existing project's free-text category; nothing else about the project changes.
const BASE = { name: 'Category fixture', tagline: 'A project whose category is wrong', descriptionMarkdown: 'Body' };

async function setRole(app: TestApp, projectId: string, userId: string, role: string) {
  if (app instanceof MultiplayerApp) app.db.projectMembers.push({ projectId, userId, role: role as never, sponsored: false, createdAt: 1 });
  else await ownerTestPool()!.query('INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,$2,$3,false,1)', [projectId, userId, role]);
}
async function setCategory(app: TestApp, projectId: string, category: string) {
  if (app instanceof MultiplayerApp) app.db.projects.find((row) => row.id === projectId)!.category = category;
  else await ownerTestPool()!.query('UPDATE projects SET category=$2 WHERE id=$1', [projectId, category]);
}
const category = (app: TestApp, slug: string, viewer: string | null = null) => app.getPublicProject(slug, viewer).then((row) => row.category);

describe('project category edits', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'admin', 'maintainer', 'platform', 'orgowner', 'orgadmin', 'outsider'])
      await app.createSeedUser({ id, email: `${id}@category.test`, username: `category_${id}`, displayName: id, password: 'password123' });
    const project = await app.createSeedProject('owner', { ...BASE, slug: 'category-fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: 'MIT' });
    projectId = project.id;
    await setCategory(app, projectId, 'tools');
    await setRole(app, projectId, 'admin', 'ADMIN');
    await setRole(app, projectId, 'maintainer', 'MAINTAINER');
    if (app instanceof MultiplayerApp) app.db.users.find((row) => row.id === 'platform')!.isPlatformAdmin = true;
    else await ownerTestPool()!.query("UPDATE users SET is_platform_admin=true WHERE id='platform'");
  });

  it('saves the category for readers and search, and a stale request whose value already won still conflicts', async () => {
    const saved = await app.updateProjectCategory('owner', 'category-fixture', { expected: 'tools', content: 'games' });
    expect({ slug: saved.slug, name: saved.name, category: saved.category }).toEqual({ slug: 'category-fixture', name: BASE.name, category: 'games' });
    expect(await category(app, 'category-fixture')).toBe('games');
    expect((await app.searchProjects(null, 'Category fixture')).find((row) => row.slug === 'category-fixture')?.category).toBe('games');
    await expect(app.updateProjectCategory('admin', 'category-fixture', { expected: 'tools', content: 'games' })).rejects.toMatchObject({ code: 'CONFLICT' });
    // Saving the value already saved, from the current value, changes nothing and succeeds.
    expect((await app.updateProjectCategory('admin', 'category-fixture', { expected: 'games', content: 'games' })).category).toBe('games');
    await app.updateProjectCategory('admin', 'category-fixture', { expected: 'games', content: 'science and research' });
    expect(await category(app, 'category-fixture')).toBe('science and research');
  });

  it('refuses maintainers, platform admins and visible people without a role', async () => {
    for (const actor of ['maintainer', 'platform', 'outsider'])
      await expect(app.updateProjectCategory(actor, 'category-fixture', { expected: 'tools', content: 'games' }), actor).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await category(app, 'category-fixture')).toBe('tools');
  });

  it('lets exactly one of two competing saves win', async () => {
    const results = await Promise.allSettled([
      app.updateProjectCategory('owner', 'category-fixture', { expected: 'tools', content: 'games' }),
      app.updateProjectCategory('admin', 'category-fixture', { expected: 'tools', content: 'science' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } });
    const winner = (results.find((result) => result.status === 'fulfilled') as PromiseFulfilledResult<{ category: string }>).value.category;
    expect(await category(app, 'category-fixture')).toBe(winner);
  });

  it('applies the name and tagline text rules to the new category and refuses unstorable text', async () => {
    const fox = '\u{1F98A}';
    await app.updateProjectCategory('owner', 'category-fixture', { expected: 'tools', content: fox.repeat(100) });
    const refused = [fox.repeat(101), '', ' \t\u00a0\u3000', '\u200b\u2060', 'two\nlines', 'two\u2028lines', 'cut\0here', 'lone \ud800', '\b', 'a\vb', 'a\fb', 'a\u007fb', 'a\u0085b'];
    for (const content of refused)
      await expect(app.updateProjectCategory('owner', 'category-fixture', { expected: fox.repeat(100), content }), JSON.stringify(content)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.updateProjectCategory('owner', 'category-fixture', { expected: 'a\0b', content: 'games' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await category(app, 'category-fixture')).toBe(fox.repeat(100));
  });

  it('matches long, empty and multi-line legacy values exactly', async () => {
    for (const legacy of ['x'.repeat(201), '', ' Spaced\nlegacy ']) {
      await setCategory(app, projectId, legacy);
      await expect(app.updateProjectCategory('owner', 'category-fixture', { expected: `${legacy}!`, content: 'games' })).rejects.toMatchObject({ code: 'CONFLICT' });
      await app.updateProjectCategory('owner', 'category-fixture', { expected: legacy, content: 'games' });
      expect(await category(app, 'category-fixture'), JSON.stringify(legacy)).toBe('games');
    }
  });

  it('lets both owning organization roles edit and hides a private project from another organization', async () => {
    const org = await app.createOrganization('orgowner', { name: 'Category Org', slug: 'category-org' });
    const other = await app.createOrganization('outsider', { name: 'Other Org', slug: 'category-other' });
    if (app instanceof MultiplayerApp) {
      app.db.organizationMembers.push({ organizationId: org.id, userId: 'orgadmin', role: 'ORG_ADMIN' });
      app.db.organizationMembers.push({ organizationId: other.id, userId: 'admin', role: 'ORG_ADMIN' });
    } else {
      await ownerTestPool()!.query("INSERT INTO org_members(organization_id,user_id,role) VALUES($1,'orgadmin','ORG_ADMIN'),($2,'admin','ORG_ADMIN')", [org.id, other.id]);
    }
    const hidden = await app.createSeedProject('orgowner', { ...BASE, slug: 'category-private', visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL', organizationId: org.id });
    // Hand the project to 'owner' so neither organization role holds a project membership.
    if (app instanceof MultiplayerApp) app.db.projectMembers = app.db.projectMembers.filter((row) => !(row.projectId === hidden.id && row.userId === 'orgowner'));
    else await ownerTestPool()!.query("DELETE FROM project_members WHERE project_id=$1 AND user_id='orgowner'", [hidden.id]);
    await setRole(app, hidden.id, 'owner', 'OWNER');
    await setCategory(app, hidden.id, 'tools');

    await app.updateProjectCategory('orgowner', 'category-private', { expected: 'tools', content: 'health' });
    expect(await category(app, 'category-private', 'owner')).toBe('health');
    // An organization admin with no project role edits an organization project it can see.
    const shared = await app.createSeedProject('orgowner', { ...BASE, slug: 'category-org-public', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: 'MIT', organizationId: org.id });
    if (app instanceof MultiplayerApp) app.db.projectMembers = app.db.projectMembers.filter((row) => row.projectId !== shared.id);
    else await ownerTestPool()!.query('DELETE FROM project_members WHERE project_id=$1', [shared.id]);
    await setCategory(app, shared.id, 'tools');
    await app.updateProjectCategory('orgadmin', 'category-org-public', { expected: 'tools', content: 'games' });
    expect(await category(app, 'category-org-public')).toBe('games');
    await expect(app.updateProjectCategory('admin', 'category-org-public', { expected: 'games', content: 'tools' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // 'admin' administers a different organization and holds no role on this project.
    for (const actor of ['admin', 'outsider'])
      await expect(app.updateProjectCategory(actor, 'category-private', { expected: 'health', content: 'tools' }), actor).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.updateProjectCategory('owner', 'no-such-project', { expected: 'tools', content: 'games' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    if (app instanceof PgApp) {
      const client = await app.pool.connect();
      try {
        // A direct app_user call answers a hidden project exactly like a missing one: no rows, no error.
        for (const id of [hidden.id, 'prj_missing']) {
          await client.query('BEGIN');
          await client.query("SELECT set_config('app.user_id','outsider',true)");
          const rows = await client.query('SELECT id FROM public.update_project_category_guarded($1, $2, $3)', [id, 'health', 'tools']);
          expect(rows.rowCount, id).toBe(0);
          await client.query('ROLLBACK');
        }
        // SQL NULL cannot slip past the checks through three-valued logic, and a control character alone is not text.
        for (const args of [[null, 'games'], ['health', null], ['health', '\b'], ['health', 'a\u001fb']]) {
          await client.query('BEGIN');
          await client.query("SELECT set_config('app.user_id','orgowner',true)");
          await expect(client.query('SELECT id FROM public.update_project_category_guarded($1, $2, $3)', [hidden.id, ...args])).rejects.toMatchObject({ code: '22023' });
          await client.query('ROLLBACK');
        }
      } finally {
        client.release();
      }
    }
    expect(await category(app, 'category-private', 'owner')).toBe('health');
  });
});
