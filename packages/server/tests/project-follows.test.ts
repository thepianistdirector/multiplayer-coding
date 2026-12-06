import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { emptyDatabase } from '../src/models.js';

describe('ordinary public project follows', () => {
  it('persists an ordinary follow and repeat follow once', async () => {
    const app = new MultiplayerApp(emptyDatabase());
    for (const name of ['owner', 'reader']) {
      await app.createSeedUser({ id: `usr_${name}`, email: `${name}@follow.test`, username: name, displayName: name, password: 'password123' });
    }
    const project = await app.createSeedProject('usr_owner', { name: 'Follow project', slug: 'follow-project', tagline: 'Follow', descriptionMarkdown: 'Follow', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    expect(await app.isFollowingProject('usr_reader', project.id)).toBe(false);
    await app.followProject('usr_reader', project.id);
    expect(await app.isFollowingProject('usr_reader', project.id)).toBe(true);
    expect(app.db.projectFollows).toEqual([{ projectId: project.id, userId: 'usr_reader' }]);
    await app.followProject('usr_reader', project.id);
    expect(app.db.projectFollows).toHaveLength(1);
    expect(app.db.projectMembers.map((member) => member.userId)).toEqual(['usr_owner']);
    expect(await app.isFollowingProject('usr_owner', project.id)).toBe(false);
    const directory = await mkdtemp(path.join(tmpdir(), 'project-follows-'));
    try {
      const file = path.join(directory, 'app.json');
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file));
      expect(await reloaded.isFollowingProject('usr_reader', project.id)).toBe(true);
      await reloaded.unfollowProject('usr_reader', project.id);
      await persistDatabase(reloaded.db, file);
      expect(await new MultiplayerApp(await loadDatabase(file)).isFollowingProject('usr_reader', project.id)).toBe(false);
    } finally { await rm(directory, { recursive: true, force: true }); }
    await app.unfollowProject('usr_reader', project.id);
    expect(await app.isFollowingProject('usr_reader', project.id)).toBe(false);
    await app.unfollowProject('usr_reader', project.id);
    expect(await app.isFollowingProject('usr_reader', project.id)).toBe(false);
  });
});
