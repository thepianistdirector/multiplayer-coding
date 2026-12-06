import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

describe('ordinary followed public projects', () => {
  let app: TestApp;
  let firstId: string;
  let secondId: string;
  beforeEach(async () => {
    app = await createTestApp();
    for (const name of ['owner', 'reader']) await app.createSeedUser({ id: `usr_${name}`, email: `${name}@followed.test`, username: name, displayName: name, password: 'password123' });
    const project = (name: string) => app.createSeedProject('usr_owner', { name, slug: name.toLowerCase(), tagline: `${name} project`, descriptionMarkdown: 'Ordinary public project', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    firstId = (await project('First')).id;
    secondId = (await project('Second')).id;
  });
  it('lists only saved follows and keeps the list distinct from project membership', async () => {
    expect(await app.listFollowedPublicProjects('usr_reader')).toEqual([]);
    await app.followProject('usr_reader', firstId);
    expect((await app.listFollowedPublicProjects('usr_reader')).map((project) => project.id)).toEqual([firstId]);
    expect(await app.listActorProjects('usr_reader')).toEqual([]);
    await app.joinCommunity('usr_reader', secondId);
    expect((await app.listActorProjects('usr_reader')).map((project) => project.id)).toEqual([secondId]);
    expect((await app.listFollowedPublicProjects('usr_reader')).map((project) => project.id)).toEqual([firstId]);
    expect(await app.listFollowedPublicProjects('usr_owner')).toEqual([]);
  });
  it('reflects repeat follow and unfollow through persisted readback without duplicate rows', async () => {
    await app.followProject('usr_reader', firstId);
    await app.followProject('usr_reader', firstId);
    await app.followProject('usr_reader', secondId);
    expect((await app.listFollowedPublicProjects('usr_reader')).map((project) => project.id)).toEqual([firstId, secondId]);
    await app.unfollowProject('usr_reader', firstId);
    expect((await app.listFollowedPublicProjects('usr_reader')).map((project) => project.id)).toEqual([secondId]);
    await app.unfollowProject('usr_reader', secondId);
    expect(await app.listFollowedPublicProjects('usr_reader')).toEqual([]);
  });
  it.skipIf(process.env.TEST_PG === '1')('survives file reload after follow and unfollow', async () => {
    if (!(app instanceof MultiplayerApp)) throw new Error('File fixture required');
    await app.followProject('usr_reader', firstId);
    const directory = await mkdtemp(path.join(tmpdir(), 'followed-home-'));
    try {
      const file = path.join(directory, 'app.json');
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file));
      expect((await reloaded.listFollowedPublicProjects('usr_reader')).map((project) => project.id)).toEqual([firstId]);
      await reloaded.unfollowProject('usr_reader', firstId);
      await persistDatabase(reloaded.db, file);
      expect(await new MultiplayerApp(await loadDatabase(file)).listFollowedPublicProjects('usr_reader')).toEqual([]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
