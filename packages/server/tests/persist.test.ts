import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileBackedApp, loadDatabase, persistDatabase } from '../src/persist.js';
import { emptyDatabase } from '../src/models.js';
import { MultiplayerApp } from '../src/app.js';

describe('legacy password migration', () => {
  it('rehashes local: passwords on load and persists the scrypt hash', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-persist-'));
    const file = path.join(dir, 'app.json');
    const db = emptyDatabase();
    db.users.push({
      id: 'usr_legacy',
      email: 'legacy@local.test',
      username: 'legacy',
      displayName: 'Legacy',
      passwordHash: 'local:secret-pass',
      bio: '',
      locale: 'en',
      isPlatformAdmin: false,
      createdAt: 1,
    });
    await persistDatabase(db, file);

    const loaded = await loadDatabase(file);
    expect(loaded.users[0]?.passwordHash.startsWith('scrypt:')).toBe(true);
    expect(loaded.users[0]?.passwordHash).not.toContain('secret-pass');
    expect(loaded.users[0]?.passwordHash).not.toMatch(/^local:/);

    const persisted = JSON.parse(await readFile(file, 'utf8')) as { users: Array<{ passwordHash: string }> };
    expect(persisted.users[0]?.passwordHash.startsWith('scrypt:')).toBe(true);
    expect(persisted.users[0]?.passwordHash).not.toContain('secret-pass');

    const app = new MultiplayerApp(loaded);
    expect((await app.signIn('legacy@local.test', 'secret-pass')).user.id).toBe('usr_legacy');
  });

  it('migrates local: hashes when createFileBackedApp loads an existing file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-persist-app-'));
    const file = path.join(dir, 'app.json');
    const db = emptyDatabase();
    db.users.push({
      id: 'usr_file',
      email: 'file@local.test',
      username: 'fileuser',
      displayName: 'File',
      passwordHash: 'local:hunter2',
      bio: '',
      locale: 'en',
      isPlatformAdmin: false,
      createdAt: 1,
    });
    await writeFile(file, JSON.stringify(db));

    const app = await createFileBackedApp(file);
    expect(app.db.users[0]?.passwordHash.startsWith('scrypt:')).toBe(true);
    expect((await app.signIn('file@local.test', 'hunter2')).user.id).toBe('usr_file');
    const persisted = JSON.parse(await readFile(file, 'utf8')) as { users: Array<{ passwordHash: string }> };
    expect(persisted.users[0]?.passwordHash.startsWith('scrypt:')).toBe(true);
  });
});
