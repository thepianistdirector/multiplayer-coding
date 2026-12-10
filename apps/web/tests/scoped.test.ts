import { DomainError } from '@multiplayer/domain';
import { expect, test } from 'vitest';
import { isCollapsibleAuthError } from '../lib/not-found';
import { listProjectTasks, loadProjectWorkspace } from '../lib/scoped';
import { createSeededTestApp, testQuery } from '../../../packages/server/tests/helpers/test-app';

async function thrown(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
}

test('anonymous can read a public project and is denied a private one', async () => {
  const app = await createSeededTestApp();
  const publicView = await listProjectTasks(app, 'neon-colony', null);
  expect(publicView.project.name).toBe('Neon Colony');
  const [saved] = await testQuery<{ id: string }>(
    "SELECT t.id FROM tasks t JOIN task_publication_entries e ON e.task_id = t.id WHERE t.project_id = $1 AND e.state = 'DRAFT' ORDER BY t.id LIMIT 1",
    [publicView.project.id],
  );
  expect(saved).toBeDefined();
  const draft = (await app.getScopedTask('neon-colony', saved!.id, 'usr_bob')).task;
  expect(publicView.tasks.map(task => task.id)).not.toContain(draft.id);
  expect((await listProjectTasks(app, 'neon-colony', 'usr_bob')).tasks.map(task => task.id)).toContain(draft.id);
  // Explicit synthetic legacy read fixture; never publish or relabel the product seed's draft tasks.
  const legacy = await app.createTask('usr_bob', publicView.project.id, { ...draft.fields, title: 'Synthetic legacy public task' });
  expect(await testQuery('SELECT state FROM task_publication_entries WHERE task_id = $1', [legacy.id])).toEqual([{ state: 'DRAFT' }]);
  await testQuery("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [legacy.id]);
  const withLegacy = await listProjectTasks(app, 'neon-colony', null);
  expect(withLegacy.tasks.map(task => task.id)).toContain(legacy.id);
  expect(withLegacy.tasks.map(task => task.id)).not.toContain(draft.id);

  const privateErr = await thrown(() => listProjectTasks(app, 'project-aster', null));
  const missingErr = await thrown(() => listProjectTasks(app, 'does-not-exist', null));
  expect(privateErr).toBeInstanceOf(DomainError);
  expect(missingErr).toBeInstanceOf(DomainError);
  expect(isCollapsibleAuthError(privateErr)).toBe(true);
  expect(isCollapsibleAuthError(missingErr)).toBe(true);
});

test('anonymous cannot see Aster org or a private workspace', async () => {
  const app = await createSeededTestApp();
  const orgErr = await thrown(() => app.listOrganizationMembers('aster-labs', null));
  const missingOrg = await thrown(() => app.listOrganizationMembers('aster-dynamics', null));
  expect(isCollapsibleAuthError(orgErr)).toBe(true);
  expect(isCollapsibleAuthError(missingOrg)).toBe(true);

  const privateWorkspace = await thrown(() => loadProjectWorkspace(app, 'project-aster', null));
  const missingWorkspace = await thrown(() => loadProjectWorkspace(app, 'no-such-project', null));
  expect(isCollapsibleAuthError(privateWorkspace)).toBe(true);
  expect(isCollapsibleAuthError(missingWorkspace)).toBe(true);
});

test('member can load the org, and anyone a public workspace', async () => {
  const app = await createSeededTestApp();
  const org = await app.listOrganizationMembers('aster-labs', 'usr_founder');
  expect(org.org.slug).toBe('aster-labs');
  expect(org.members.length).toBeGreaterThan(0);

  const neon = await loadProjectWorkspace(app, 'neon-colony', null);
  expect(neon.project.slug).toBe('neon-colony');
});
