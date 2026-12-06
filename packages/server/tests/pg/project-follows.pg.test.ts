import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertUser, openPgHarness, PG_ENABLED, projectInput, resetHarness, type PgHarness } from './harness.js';

describe.skipIf(!PG_ENABLED)('ordinary public project follows', () => {
  let harness: PgHarness;
  beforeAll(async () => { harness = await openPgHarness(); await resetHarness(harness); });
  afterAll(async () => { await harness?.close(); });
  it('persists an ordinary follow and repeat follow once', async () => {
    for (const name of ['owner', 'reader']) await insertUser(harness.owner, { id: `usr_${name}`, email: `${name}@follow.test`, username: name });
    const project = await harness.app.createSeedProject('usr_owner', projectInput('follow-project'));
    expect(await harness.app.isFollowingProject('usr_reader', project.id)).toBe(false);
    await harness.app.followProject('usr_reader', project.id);
    expect(await harness.app.isFollowingProject('usr_reader', project.id)).toBe(true);
    const saved = () => harness.owner.query('SELECT project_id, user_id FROM follows WHERE project_id=$1', [project.id]);
    expect((await saved()).rows).toEqual([{ project_id: project.id, user_id: 'usr_reader' }]);
    await harness.app.followProject('usr_reader', project.id);
    expect((await saved()).rows).toHaveLength(1);
    expect(await harness.app.isFollowingProject('usr_owner', project.id)).toBe(false);
    expect((await harness.owner.query('SELECT user_id, role FROM project_members WHERE project_id=$1', [project.id])).rows).toEqual([{ user_id: 'usr_owner', role: 'OWNER' }]);
    await harness.app.unfollowProject('usr_reader', project.id);
    expect(await harness.app.isFollowingProject('usr_reader', project.id)).toBe(false);
    await harness.app.unfollowProject('usr_reader', project.id);
    expect(await harness.app.isFollowingProject('usr_reader', project.id)).toBe(false);
    expect((await saved()).rows).toEqual([]);
  });
});
