import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedApp } from '../../src/seed.js';
import { withService } from '../../src/pg/client.js';
import { openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

describe.skipIf(!PG_ENABLED)('repository connection helper actor and current role', () => {
  let harness: PgHarness, projectId: string;
  beforeAll(async () => { harness = await openPgHarness(); });
  beforeEach(async () => {
    await resetHarness(harness);
    // These cases count repository rows, so the demo projects start without one.
    await seedApp(harness.app, { connectRepositories: false });
    projectId = (await harness.app.getProjectBySlug('neon-colony', 'usr_bob')).id;
  });
  afterAll(async () => { await harness?.close(); });
  const save = (contextActor: string | null, parameterActor: string | null, visibility: string | null = 'PUBLIC') =>
    withService(harness.app.servicePool, contextActor, async (tx) => tx.query(
      `SELECT * FROM public.save_repository_connection_guarded(
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      ['helper_repo',projectId,'repo','42',99,'R_42','7','U_7','octo','octo/repo',
        'https://github.com/octo/repo','main',visibility,null,null,null,null,null,parameterActor,1,1],
    ));
  it.each([
    { label: 'both absent', context: null, parameter: null },
    { label: 'both blank', context: '   ', parameter: '   ' },
    { label: 'missing parameter', context: 'usr_bob', parameter: null },
    { label: 'missing context', context: null, parameter: 'usr_bob' },
    { label: 'mismatched actor', context: 'usr_bob', parameter: 'usr_alice' },
    { label: 'actor without current role', context: 'usr_alice', parameter: 'usr_alice' },
  ])('rejects $label without repository writes', async ({ context, parameter }) => {
    await expect(save(context, parameter)).rejects.toMatchObject({ code: '42501' });
    expect((await harness.owner.query('SELECT id FROM repositories WHERE project_id=$1', [projectId])).rows).toEqual([]);
  });
  it('rejects NULL visibility through both helper and new GitHub constraint', async () => {
    await expect(save('usr_bob', 'usr_bob', null)).rejects.toMatchObject({ code: '22023' });
    expect((await harness.owner.query('SELECT id FROM repositories WHERE project_id=$1', [projectId])).rows).toEqual([]);
    await save('usr_bob', 'usr_bob');
    await expect(harness.owner.query('UPDATE repositories SET visibility=NULL WHERE project_id=$1', [projectId])).rejects.toMatchObject({ code: '23514', constraint: 'repositories_github_visibility_check' });
    expect((await harness.owner.query('SELECT visibility FROM repositories WHERE project_id=$1', [projectId])).rows).toEqual([{ visibility: 'PUBLIC' }]);
  });
  it('accepts current owner and maintainer and rejects a removed maintainer', async () => {
    expect((await save('usr_bob', 'usr_bob')).rowCount).toBe(1);
    const invite = await harness.app.inviteToProject('usr_bob', projectId, 'alice@local.test', 'MAINTAINER');
    await harness.app.acceptInvite('usr_alice', invite.token);
    expect((await save('usr_alice', 'usr_alice')).rowCount).toBe(1);
    await harness.owner.query("UPDATE project_members SET role='MEMBER' WHERE project_id=$1 AND user_id='usr_alice'", [projectId]);
    await expect(save('usr_alice', 'usr_alice')).rejects.toMatchObject({ code: '42501' });
    expect((await harness.owner.query('SELECT connected_by_user_id FROM repositories WHERE project_id=$1', [projectId])).rows).toEqual([{ connected_by_user_id: 'usr_alice' }]);
  });
});
