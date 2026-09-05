import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { seedApp } from '../src/seed.js';

describe('jam registration identity', () => {
  it('reuses the same jam, project, and team name while preserving distinct teams and projects', async () => {
    const app = await seedApp();
    const jam = (await app.getJamBySlug('agentic-game-jam-2026')).jam;
    const pixel = await app.getPublicProject('pixel-commons', 'usr_alice');
    const neon = await app.getPublicProject('neon-colony', 'usr_alice');
    await app.joinCommunity('usr_alice', neon.id);
    const grantCountFor = (projectId: string) =>
      app.db.grants.filter(
        (grant) =>
          grant.source === 'build_jam' &&
          grant.planKey === 'project_boost' &&
          grant.subjectType === 'project' &&
          grant.subjectId === projectId &&
          grant.startsAt === jam.startsAt &&
          grant.expiresAt === jam.endsAt,
      ).length;

    const [first, retry] = await Promise.all([
      app.registerJamTeam('usr_alice', jam.id, 'alice-team', pixel.id),
      app.registerJamTeam('usr_alice', jam.id, 'alice-team', pixel.id),
    ]);
    const grantCount = grantCountFor(pixel.id);

    expect(retry).toEqual(first);
    expect(grantCount).toBeGreaterThan(0);
    expect(
      app.db.jamTeams.filter(
        (team) =>
          team.jamId === jam.id && team.projectId === pixel.id && team.name === 'alice-team',
      ),
    ).toHaveLength(1);
    expect(grantCountFor(pixel.id)).toBe(grantCount);

    const otherTeam = await app.registerJamTeam(
      'usr_alice',
      jam.id,
      'collaborator-team',
      pixel.id,
    );
    expect(grantCountFor(pixel.id)).toBe(grantCount);

    const otherProject = await Promise.all([
      app.registerJamTeam('usr_alice', jam.id, 'alice-team', neon.id),
      app.registerJamTeam('usr_alice', jam.id, 'collaborator-neon', neon.id),
    ]);
    expect(otherTeam.id).not.toBe(first.id);
    expect(otherProject[0]?.id).not.toBe(otherProject[1]?.id);
    expect(grantCountFor(neon.id)).toBe(grantCount);
    expect(app.db.jamTeams.filter((team) => team.jamId === jam.id)).toHaveLength(4);

    const own = await app.listOwnJamTeams('usr_alice', jam.id);
    expect(own.map((team) => team.projectId).sort()).toEqual([neon.id, pixel.id].sort());
    expect(own.every((team) => team.name === 'alice-team')).toBe(true);

    const directory = await mkdtemp(path.join(tmpdir(), 'jam-registration-'));
    const file = path.join(directory, 'app.json');
    try {
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file), app.adapters);
      expect(await reloaded.listOwnJamTeams('usr_alice', jam.id)).toEqual(own);
      expect(
        await reloaded.registerJamTeam('usr_alice', jam.id, 'alice-team', pixel.id),
      ).toEqual(first);
      expect(
        reloaded.db.jamTeams.filter(
          (team) =>
            team.jamId === jam.id && team.projectId === pixel.id && team.name === 'alice-team',
        ),
      ).toHaveLength(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
