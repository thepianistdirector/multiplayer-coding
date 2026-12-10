import { beforeEach, describe, expect, it } from 'vitest';
import { createSeededTestApp, testQuery, type TestApp } from './helpers/test-app.js';

describe('co-maintainers', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    app = await createSeededTestApp();
    projectId = (await app.getProjectBySlug('neon-colony', 'usr_bob')).id;
  });

  const roleOf = async (userId: string) =>
    (await app.listProjectMembers('neon-colony', 'usr_bob')).members.find((member) => member.userId === userId)?.role;

  it('lets the owner add a maintainer by username, and take the role back', async () => {
    const newcomer = 'usr_private-member';
    expect(await roleOf(newcomer)).toBeUndefined();

    await app.setCoMaintainer('usr_bob', 'neon-colony', ' @AsterMember ', true);
    expect(await roleOf(newcomer)).toBe('MAINTAINER');
    const project = await app.getProjectBySlug('neon-colony', newcomer);
    expect((await app.capabilitiesFor(newcomer, project)).has('task.create')).toBe(true);

    await app.setCoMaintainer('usr_bob', 'neon-colony', 'astermember', false);
    expect(await roleOf(newcomer)).toBe('MEMBER');
  });

  it('refuses everyone but the owner, a maintainer included', async () => {
    await app.setCoMaintainer('usr_bob', 'neon-colony', 'reviewer', true);
    const refused = { code: 'FORBIDDEN', message: 'Only the project owner can change maintainers' };

    await expect(app.setCoMaintainer('usr_reviewer', 'neon-colony', 'observer', true)).rejects.toMatchObject(refused);
    await expect(app.setCoMaintainer('usr_observer', 'neon-colony', 'observer', true)).rejects.toMatchObject(refused);
    await expect(app.setCoMaintainer('usr_observer', 'neon-colony', 'reviewer', false)).rejects.toMatchObject(refused);
    expect(await roleOf('usr_reviewer')).toBe('MAINTAINER');
  });

  it('says when no account has that username, and never changes the owner', async () => {
    await expect(app.setCoMaintainer('usr_bob', 'neon-colony', 'nobody-here', true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No Tanduna account has that username',
    });
    await expect(app.setCoMaintainer('usr_bob', 'neon-colony', 'bob', false)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'The owner’s role cannot be changed',
    });
    expect(await roleOf('usr_bob')).toBe('OWNER');
  });

  it('promotes an existing member while the project is paused, without a builder notice', async () => {
    await testQuery("UPDATE projects SET status = 'PAUSED' WHERE id = $1", [projectId]);

    await app.setCoMaintainer('usr_bob', 'neon-colony', 'observer', true);
    expect(await roleOf('usr_observer')).toBe('MAINTAINER');
    expect((await app.inbox('usr_observer')).map((notice) => notice.title)).not.toContain('Builder access granted');
  });

  it('refuses a database call with no signed-in person, even on an archived project', async () => {
    await testQuery("UPDATE projects SET status = 'ARCHIVED', archived_at = 1 WHERE id = $1", [projectId]);

    await expect(
      testQuery('SELECT set_project_co_maintainer($1, $2, NULL, true, 1)', [projectId, 'usr_private-member']),
    ).rejects.toThrow('co-maintainer change denied');
  });

  it('leaves an admin as an admin', async () => {
    await app.setCoMaintainer('usr_bob', 'neon-colony', 'reviewer', true);
    await testQuery("UPDATE project_members SET role = 'ADMIN' WHERE project_id = $1 AND user_id = $2", [projectId, 'usr_reviewer']);

    await app.setCoMaintainer('usr_bob', 'neon-colony', 'reviewer', true);
    await app.setCoMaintainer('usr_bob', 'neon-colony', 'reviewer', false);
    expect(await roleOf('usr_reviewer')).toBe('ADMIN');
  });
});
