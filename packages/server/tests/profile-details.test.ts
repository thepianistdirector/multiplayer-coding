import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { parseProfileDetailsPatch } from '../src/profile-details.js';
import { createFileBackedApp, persistDatabase } from '../src/persist.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';

const details = {
  displayName: 'Ada Lovelace',
  bio: 'First line\r\n\n  Second line  ',
  skills: [
    { id: 'sk_math', name: 'Mathematics' },
    { id: 'sk_art', name: '  Art  ' },
  ],
  links: [
    { id: 'ln_work', label: '  Work  ', url: 'HTTPS://EXAMPLE.TEST/work' },
    { id: 'ln_notes', label: 'Notes', url: 'http://example.test/notes' },
  ],
};
async function fixture() {
  const app = new MultiplayerApp();
  await app.createLocalUser({
    id: 'owner',
    username: 'ada',
    email: 'ada@local.test',
    displayName: 'Ada',
    password: 'local-password',
  });
  await app.createLocalUser({
    id: 'other',
    username: 'other',
    email: 'other@local.test',
    displayName: 'Other',
    password: 'local-password',
  });
  return app;
}
describe('profile details file contract', () => {
  it('patches, reorders, clears and reloads persisted public metadata with stable IDs', async () => {
    const app = await fixture();
    const dir = await mkdtemp(path.join(tmpdir(), 't066-profile-'));
    try {
      const file = path.join(dir, 'app.json');
      await persistDatabase(app.db, file);
      const saved = await createFileBackedApp(file);
      expect(await saved.getPublicProfile('ada')).toMatchObject({ skills: [], links: [] });
      const first = await saved.updateProfile('owner', details);
      expect(first.bio).toBe(details.bio);
      expect(first.skills).toEqual(details.skills);
      expect(first.links[0]).toEqual({ ...details.links[0], url: 'https://example.test/work' });
      const reordered = await saved.updateProfile('owner', {
        skills: [...first.skills].reverse(),
        links: [...first.links].reverse(),
      });
      const bioOnly = await saved.updateProfile('owner', { bio: 'Changed\n\n' });
      expect(bioOnly).toEqual({ ...reordered, bio: 'Changed\n\n' });
      expect(await (await createFileBackedApp(file)).getPublicProfile('ada')).toEqual(bioOnly);
      const cleared = await saved.updateProfile('owner', { links: [], bio: '' });
      expect(cleared).toEqual({ ...bioOnly, links: [], bio: '' });
      expect(await saved.updateProfile('owner', {})).toEqual(cleared);
      expect(JSON.parse(await readFile(file, 'utf8')).profileDetails).toHaveLength(1);
      first.skills[0]!.name = 'caller mutation';
      expect((await saved.getPublicProfile('ada')).skills).toEqual(reordered.skills);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('defaults legacy file data without changing historical user bytes', async () => {
    const app = await fixture();
    const before = structuredClone(app.db.users);
    const snapshot = structuredClone(app.db) as Partial<typeof app.db>;
    delete snapshot.profileDetails;
    const legacy = new MultiplayerApp(snapshot as typeof app.db);
    expect(await legacy.getPublicProfile('ada')).toMatchObject({ skills: [], links: [] });
    expect(legacy.db.users).toEqual(before);
  });
  it('rejects identity fields and invalid collections before any part of the write', async () => {
    const app = await fixture();
    await app.updateProfile('owner', details);
    const before = await app.snapshot();
    for (const input of [
      { displayName: 'Changed', links: [{ id: 'bad', label: 'Bad', url: 'javascript:alert(1)' }] },
      {
        bio: 'Changed',
        skills: [
          { id: 'same', name: 'One' },
          { id: 'same', name: 'Two' },
        ],
      },
      { userId: 'other', bio: 'Changed' },
      { email: 'changed@local.test' },
      { isPlatformAdmin: true },
      { skills: null },
      { bio: null },
      { links: [{ id: 'a', label: 'A', url: 'https://user:pass@example.test' }] },
    ]) {
      await expect(app.updateProfile('owner', input as never)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
      expect(await app.snapshot()).toEqual(before);
    }
  });
  it('targets only the actor and returns public fields without private projects', async () => {
    const app = await fixture();
    const before = structuredClone(app.db.users[0]);
    await app.createSeedProject('owner', {
      name: 'Hidden',
      slug: 'hidden',
      tagline: '',
      descriptionMarkdown: '',
      visibility: 'PRIVATE',
      kind: 'PRIVATE_COMMERCIAL',
    });
    const result = await app.updateProfile('other', details);
    expect(app.db.users[0]).toEqual(before);
    expect(Object.keys(result).sort()).toEqual([
      'bio',
      'displayName',
      'links',
      'projects',
      'skills',
      'username',
    ]);
    expect((await app.getPublicProfile('ada')).projects).toEqual([]);
    expect(result.username).toBe('other');
    await expect(app.updateProfile('missing', {})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('does not mutate memory after failed durable persistence; retry keeps independent fields', async () => {
    const app = await fixture();
    const before = await app.snapshot();
    registerTaskPublicationPersistence(app, async () => {
      throw new Error('disk failed');
    });
    await expect(app.updateProfile('owner', details)).rejects.toThrow('disk failed');
    expect(await app.snapshot()).toEqual(before);
    registerTaskPublicationPersistence(app, async (_snapshot, commit) => {
      commit();
    });
    await Promise.all([
      app.updateProfile('owner', { bio: 'Independent bio' }),
      app.updateProfile('owner', { skills: details.skills }),
    ]);
    expect(await app.getPublicProfile('ada')).toMatchObject({
      bio: 'Independent bio',
      skills: details.skills,
    });
  });
  it('preserves a completed native username claim and ordinary save during the awaited profile read', async () => {
    const fixtureApp = await fixture();
    // Explicit local onboarding fixture: this authenticated actor has not claimed a handle yet.
    fixtureApp.db.users.find((user) => user.id === 'owner')!.usernameClaimedAt = null;
    const dir = await mkdtemp(path.join(tmpdir(), 't066-profile-identity-'));
    try {
      const file = path.join(dir, 'app.json');
      await persistDatabase(fixtureApp.db, file);
      const app = await createFileBackedApp(file);
      const session = await app.signIn('ada@local.test', 'local-password');
      await persistDatabase(app.db, file);
      const actualRead = app.getPublicProfile.bind(app);
      let enter!: () => void, release!: () => void;
      const entered = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      app.getPublicProfile = async (username) => {
        const view = await actualRead(username);
        enter();
        await gate;
        return view;
      };
      const pending = app.updateProfile('owner', { bio: 'New public bio' });
      await entered;
      await app.claimUsername(session.token, 'newhandle');
      await persistDatabase(app.db, file);
      const claimed = JSON.parse(await readFile(file, 'utf8')).users.find(
        (user: { id: string }) => user.id === 'owner',
      );
      expect(claimed.username).toBe('newhandle');
      expect(claimed.usernameClaimedAt).not.toBeNull();
      release();
      const result = await pending;
      const expected = { ...claimed, bio: 'New public bio' };
      expect(app.db.users.find((user) => user.id === 'owner')).toEqual(expected);
      expect(
        JSON.parse(await readFile(file, 'utf8')).users.find(
          (user: { id: string }) => user.id === 'owner',
        ),
      ).toEqual(expected);
      const reloaded = await createFileBackedApp(file);
      expect(reloaded.db.users.find((user) => user.id === 'owner')).toEqual(expected);
      expect(result).toEqual(await reloaded.getPublicProfile('newhandle'));
      expect(result.username).toBe('newhandle');
      await expect(reloaded.getPublicProfile('ada')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects sparse skills and links before memory or disk writes', async () => {
    const fixtureApp = await fixture();
    const dir = await mkdtemp(path.join(tmpdir(), 't066-profile-sparse-'));
    try {
      const file = path.join(dir, 'app.json');
      await persistDatabase(fixtureApp.db, file);
      const app = await createFileBackedApp(file);
      await app.updateProfile('owner', details);
      const disk = await readFile(file, 'utf8'),
        memory = await app.snapshot();
      const sparseSkills = [{ id: 'valid', name: 'Valid' }];
      sparseSkills.length = 2;
      const sparseLinks = [{ id: 'valid', label: 'Valid', url: 'https://example.test' }];
      sparseLinks.length = 2;
      for (const patch of [
        { skills: new Array(1) },
        { links: new Array(1) },
        { skills: sparseSkills },
        { links: sparseLinks },
      ]) {
        await expect(
          app.updateProfile('owner', { bio: 'Must not persist', ...patch }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
        expect(await app.snapshot()).toEqual(memory);
        expect(await readFile(file, 'utf8')).toBe(disk);
      }
      expect(await (await createFileBackedApp(file)).getPublicProfile('ada')).toEqual(
        await app.getPublicProfile('ada'),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects stale expected text and item order without changing memory or disk', async () => {
    const fixtureApp = await fixture();
    const dir = await mkdtemp(path.join(tmpdir(), 't066-profile-expected-'));
    try {
      const file = path.join(dir, 'app.json');
      await persistDatabase(fixtureApp.db, file);
      const app = await createFileBackedApp(file);
      const first = await app.updateProfile('owner', details);
      await app.updateProfile(
        'owner',
        { bio: 'Newer bio', skills: [...first.skills].reverse() },
        { bio: first.bio, skills: first.skills },
      );
      const memory = await app.snapshot(),
        disk = await readFile(file, 'utf8');
      await expect(
        app.updateProfile('owner', { bio: 'Stale overwrite' }, { bio: first.bio }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(
        app.updateProfile('owner', { skills: [] }, { skills: first.skills }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(await app.snapshot()).toEqual(memory);
      expect(await readFile(file, 'utf8')).toBe(disk);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('compares only dirty fields and canonical URLs, preserving independent concurrent changes', async () => {
    const app = await fixture();
    const first = await app.getPublicProfile('ada');
    await Promise.all([
      app.updateProfile('owner', { bio: 'New bio' }, { bio: first.bio }),
      app.updateProfile('owner', { skills: details.skills }, { skills: first.skills }),
    ]);
    expect(await app.getPublicProfile('ada')).toMatchObject({
      bio: 'New bio',
      skills: details.skills,
    });
    await app.updateProfile('owner', { links: details.links }, { links: [] });
    const changed = await app.updateProfile('owner', { links: [] }, { links: details.links });
    expect(changed).toMatchObject({ bio: 'New bio', skills: details.skills, links: [] });
    // Omitted expected remains compatible with the existing internal last-writer API.
    expect((await app.updateProfile('owner', { bio: 'Explicit legacy update' })).bio).toBe(
      'Explicit legacy update',
    );
  });

  it('rejects missing, extra, unknown and sparse expected fields before writing', async () => {
    const app = await fixture(),
      before = await app.snapshot();
    for (const expected of [
      {},
      { bio: '', displayName: 'Ada' },
      { bio: '', userId: 'owner' },
      null,
    ]) {
      await expect(
        app.updateProfile('owner', { bio: 'Must not write' }, expected as never),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(await app.snapshot()).toEqual(before);
    }
    await expect(
      app.updateProfile('owner', { skills: [] }, { skills: new Array(1) }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await app.snapshot()).toEqual(before);
  });

  it('allows expected legacy empty or overlong text solely for repairing bounded new values', async () => {
    const app = await fixture();
    const user = app.db.users.find((row) => row.id === 'owner')!;
    user.displayName = '';
    user.bio = 'B'.repeat(4001);
    const empty = await app.getPublicProfile('ada');
    const repaired = await app.updateProfile(
      'owner',
      { displayName: 'Repaired', bio: 'Short bio' },
      { displayName: empty.displayName, bio: empty.bio },
    );
    expect(repaired).toMatchObject({ displayName: 'Repaired', bio: 'Short bio' });
    user.displayName = 'N'.repeat(101);
    const longName = user.displayName;
    expect(
      (await app.updateProfile('owner', { displayName: 'Bounded name' }, { displayName: longName }))
        .displayName,
    ).toBe('Bounded name');
    await expect(
      app.updateProfile('owner', { displayName: '' }, { displayName: 'Bounded name' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      app.updateProfile('owner', { bio: 'B'.repeat(4001) }, { bio: 'Short bio' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('bounds collections and preserves author text while normalizing only navigable URLs', () => {
    expect(parseProfileDetailsPatch(details)).toMatchObject({
      bio: details.bio,
      skills: details.skills,
    });
    for (const value of [
      undefined,
      [],
      { unknown: true },
      { displayName: ' ' },
      { bio: '\0' },
      { bio: '\ud800' },
      { links: [{ id: 'ok', label: '', url: 'https://example.test' }] },
      { skills: Array.from({ length: 31 }, (_, i) => ({ id: `s${i}`, name: 'S' })) },
      { links: [{ id: 'space id', label: 'X', url: 'https://example.test' }] },
    ]) {
      expect(() => parseProfileDetailsPatch(value)).toThrow();
    }
  });
});
