import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

describe.skipIf(!PG_ENABLED)('jam registration identity pg', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_sponsor',
      email: 'sponsor@local.test',
      username: 'sponsor',
      isJamHost: true,
    });
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
    });
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('serializes retries and restores the actor registration projection from saved rows', async () => {
    const pixel = await harness.app.createSeedProject('usr_alice', projectInput('pixel'));
    const neon = await harness.app.createSeedProject('usr_bob', projectInput('neon'));
    await harness.app.joinCommunity('usr_alice', neon.id);
    const jam = await harness.app.createJam('usr_sponsor', {
      slug: 'retry-jam',
      name: 'Retry Jam',
      description: 'Exercise ordinary registration retries.',
      startsAt: Date.now() - 1_000,
      endsAt: Date.now() + 86_400_000,
    });
    const grantCount = async (projectId: string) => {
      const result = await harness.owner.query<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM entitlement_grants
         WHERE source = 'build_jam'
           AND plan_key = 'project_boost'
           AND subject_type = 'project'
           AND subject_id = $1
           AND starts_at = $2
           AND expires_at = $3`,
        [projectId, jam.startsAt, jam.endsAt],
      );
      return result.rows[0]?.count ?? 0;
    };

    const [first, retry] = await Promise.all([
      harness.app.registerJamTeam('usr_alice', jam.id, 'alice-team', pixel.id),
      harness.app.registerJamTeam('usr_alice', jam.id, 'alice-team', pixel.id),
    ]);
    expect(retry).toEqual(first);
    const singleProjectGrantCount = await grantCount(pixel.id);
    expect(singleProjectGrantCount).toBeGreaterThan(0);
    const exact = await harness.owner.query<{ id: string }>(
      `SELECT id FROM jam_teams
       WHERE jam_id = $1 AND project_id = $2 AND name = $3`,
      [jam.id, pixel.id, 'alice-team'],
    );
    expect(exact.rows).toEqual([{ id: first.id }]);

    const otherTeam = await harness.app.registerJamTeam(
      'usr_alice',
      jam.id,
      'collaborator-team',
      pixel.id,
    );
    expect(await grantCount(pixel.id)).toBe(singleProjectGrantCount);
    const otherProject = await Promise.all([
      harness.app.registerJamTeam('usr_alice', jam.id, 'alice-team', neon.id),
      harness.app.registerJamTeam('usr_alice', jam.id, 'collaborator-neon', neon.id),
    ]);
    expect(otherTeam.id).not.toBe(first.id);
    expect(otherProject[0]?.id).not.toBe(otherProject[1]?.id);
    expect(await grantCount(neon.id)).toBe(singleProjectGrantCount);

    const own = await harness.app.listOwnJamTeams('usr_alice', jam.id);
    expect(own.map((team) => team.projectId).sort()).toEqual([neon.id, pixel.id].sort());
    expect(own.every((team) => team.name === 'alice-team')).toBe(true);

    expect(
      await harness.app.registerJamTeam('usr_alice', jam.id, 'alice-team', pixel.id),
    ).toEqual(first);
    expect(await harness.app.listOwnJamTeams('usr_alice', jam.id)).toEqual(own);
    const all = await harness.owner.query<{ name: string; project_id: string }>(
      `SELECT name, project_id FROM jam_teams WHERE jam_id = $1 ORDER BY name, project_id`,
      [jam.id],
    );
    expect(all.rows).toHaveLength(4);
  });
});
