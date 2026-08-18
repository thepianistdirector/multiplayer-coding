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

describe('legacy OWNER-role invites', () => {
  it('never mint an owner on accept, even for persisted pre-guard rows', async () => {
    const app = new MultiplayerApp(emptyDatabase());
    const owner = await app.createLocalUser({
      email: 'own@local.test',
      username: 'legacyowner',
      displayName: 'Own',
      password: 'password123',
    });
    const invitee = await app.createLocalUser({
      email: 'inv@local.test',
      username: 'legacyinvitee',
      displayName: 'Inv',
      password: 'password123',
    });
    const project = await app.createProject(owner.id, {
      name: 'Legacy',
      slug: 'legacy-proj',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    // Simulate a pre-guard persisted OWNER invite (cannot be created via the
    // contract anymore).
    app.db.projectInvites.push({
      id: 'inv_legacy_owner',
      projectId: project.id,
      email: invitee.email,
      role: 'OWNER',
      token: 'invtok_legacy_owner',
      createdAt: Date.now(),
      createdByUserId: owner.id,
      expiresAt: Date.now() + 3600_000,
      acceptedAt: null,
      acceptedByUserId: null,
      revokedAt: null,
    });
    await expect(app.acceptInvite(invitee.id, 'invtok_legacy_owner')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(
      app.db.projectMembers.some(
        (member) => member.projectId === project.id && member.userId === invitee.id,
      ),
    ).toBe(false);
  });
});
