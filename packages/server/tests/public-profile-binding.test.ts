import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { createFileBackedApp, persistDatabase } from '../src/persist.js';

async function fixture() {
  const app = new MultiplayerApp();
  for (const [id, username] of [
    ['original', 'savedhandle'],
    ['replacement', 'otherhandle'],
  ]) {
    await app.createLocalUser({
      id: id!,
      username: username!,
      email: `${id}@local.test`,
      displayName: id!,
      password: 'local-password',
    });
  }
  return app;
}

async function reassign(app: MultiplayerApp) {
  // Recovery may clear this claim; reproduce its state without changing recovery policy.
  for (const user of app.db.users) user.usernameClaimedAt = null;
  const original = await app.signIn('original@local.test', 'local-password');
  const replacement = await app.signIn('replacement@local.test', 'local-password');
  await app.claimUsername(original.token, 'newhandle');
  await app.claimUsername(replacement.token, 'savedhandle');
}

const projectInput = (slug: string) => ({
  name: slug,
  slug,
  tagline: '',
  descriptionMarkdown: '',
  visibility: 'PUBLIC' as const,
  kind: 'OPEN_SOURCE' as const,
});

describe('public profile identity binding, file backend', () => {
  it('preserves ordinary and same-identity public profiles without exposing new fields', async () => {
    const app = await fixture();
    const profile = await app.getPublicProfile('savedhandle');
    expect(await app.getPublicProfile('savedhandle', 'original')).toEqual(profile);
    expect(Object.keys(profile).sort()).toEqual([
      'bio',
      'displayName',
      'links',
      'projects',
      'skills',
      'username',
    ]);
    for (const expectedId of ['replacement', 'missing', '', 'ORIGINAL']) {
      await expect(app.getPublicProfile('savedhandle', expectedId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }
  });

  it('rejects a saved binding after another identity claims the handle, including after reload', async () => {
    const app = await fixture();
    await reassign(app);
    const dir = await mkdtemp(path.join(tmpdir(), 'profile-binding-'));
    try {
      const file = path.join(dir, 'app.json');
      await persistDatabase(app.db, file);
      for (const current of [app, await createFileBackedApp(file)]) {
        await expect(current.getPublicProfile('savedhandle', 'original')).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
        expect(await current.getPublicProfile('savedhandle')).toMatchObject({
          displayName: 'replacement',
        });
        expect(await current.getPublicProfile('savedhandle', 'replacement')).toMatchObject({
          displayName: 'replacement',
        });
        expect(await current.getPublicProfile('newhandle', 'original')).toMatchObject({
          displayName: 'original',
        });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('returns the same not-found result for missing usernames and deleted bound users', async () => {
    const app = await fixture();
    app.db.users = app.db.users.filter((user) => user.id !== 'original');
    for (const [username, userId] of [
      ['savedhandle', 'original'],
      ['absent', 'replacement'],
      ['otherhandle', 'original'],
    ]) {
      await expect(app.getPublicProfile(username!, userId!)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }
  });

  it('keeps profile and project ownership on the resolved identity during handle reassignment', async () => {
    const app = await fixture();
    await app.createSeedProject('original', projectInput('original-project'));
    await app.createSeedProject('replacement', projectInput('replacement-project'));
    const search = app.searchProjects.bind(app);
    vi.spyOn(app, 'searchProjects').mockImplementationOnce(async (viewer) => {
      await reassign(app);
      return search(viewer);
    });
    const profile = await app.getPublicProfile('savedhandle', 'original');
    expect(profile).toMatchObject({ username: 'savedhandle', displayName: 'original' });
    expect(profile.projects.map((project) => project.slug)).toEqual(['original-project']);
    await expect(app.getPublicProfile('savedhandle', 'original')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(
      (await app.getPublicProfile('savedhandle')).projects.map((project) => project.slug),
    ).toEqual(['replacement-project']);
  });
});
