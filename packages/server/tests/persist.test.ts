import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileBackedApp, loadDatabase, persistDatabase } from '../src/persist.js';
import { emptyDatabase, type PersistedDatabase } from '../src/models.js';
import { MultiplayerApp } from '../src/app.js';
import { hashToken } from '../src/auth/tokens.js';

describe('legacy password migration', () => {
  it('rehashes local: passwords on load and persists the scrypt hash', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-persist-'));
    const file = path.join(dir, 'app.json');
    const db: PersistedDatabase = { ...emptyDatabase(), users: [] };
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
    const signedIn = await app.signIn('legacy@local.test', 'secret-pass');
    expect(signedIn.user.id).toBe('usr_legacy');
    // A row written before this wave has no proof column and no jam-host flag. Hydration
    // fills both, because absent is a third value: `undefined` reads differently from
    // null in a JSON response and in `'emailVerifiedAt' in user`, and the auth model
    // branches on that field. Migrated Postgres rows read null and false, so that is what
    // a legacy file reads too — unproven, which is exactly what a pre-wave row is.
    expect(signedIn.user.emailVerifiedAt).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(signedIn.user, 'emailVerifiedAt')).toBe(true);
    expect(signedIn.user.isJamHost).toBe(false);
    expect((await app.sessionUser(signedIn.token))?.emailVerifiedAt).toBeNull();
    // The third hydrated field goes the other way, and it was the one nobody observed: a
    // pre-wave row already has a chosen handle, so it is claimed, and defaulting it to null
    // would push every existing account back through onboarding on the next deploy.
    expect(signedIn.user.usernameClaimedAt).toBe(1);
    expect(signedIn.user.username).toBe('legacy');
  });

  it('migrates local: hashes when createFileBackedApp loads an existing file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-persist-app-'));
    const file = path.join(dir, 'app.json');
    const db: PersistedDatabase = { ...emptyDatabase(), users: [] };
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

describe('recoverable OAuth persistence', () => {
  it('hydrates legacy pending state and persists only staged normalized identity', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-oauth-persist-'));
    const file = path.join(dir, 'app.json');
    const legacy = {
      ...emptyDatabase(),
      oauthStates: [
        {
          id: 'ost_legacy',
          stateHash: hashToken('oas_raw_state'),
          provider: 'github' as const,
          purpose: 'sign_in' as const,
          sessionId: null,
          redirectTo: '/app',
          codeVerifier: 'pkce-verifier',
          createdAt: 1,
          expiresAt: 2,
          consumedAt: null,
          accessToken: 'github-provider-access-token',
          sessionToken: 'raw-session-token',
          refreshToken: 'raw-refresh-token',
        },
      ],
    };
    await writeFile(file, JSON.stringify(legacy));
    const loaded = await loadDatabase(file);
    expect(loaded.oauthStates[0]).toMatchObject({
      claimHash: null,
      claimExpiresAt: null,
      stagedAt: null,
      completionExpiresAt: null,
    });
    const rewrittenOnLoad = await readFile(file, 'utf8');
    expect(rewrittenOnLoad).not.toContain('github-provider-access-token');
    expect(rewrittenOnLoad).not.toContain('raw-session-token');
    expect(rewrittenOnLoad).not.toContain('raw-refresh-token');
    expect((await readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);

    loaded.oauthStates[0] = {
      ...loaded.oauthStates[0]!,
      codeVerifier: null,
      stagedProviderUserId: '12345',
      stagedLogin: 'octocat',
      stagedEmail: 'octocat@example.com',
      stagedDisplayName: 'Octo Cat',
      stagedAt: 10,
      completionExpiresAt: 20,
    };
    await persistDatabase(loaded, file);
    const written = await readFile(file, 'utf8');
    const persisted = JSON.parse(written) as PersistedDatabase;
    expect(persisted.oauthStates[0]).toMatchObject({
      codeVerifier: null,
      claimHash: null,
      stagedProviderUserId: '12345',
      stagedLogin: 'octocat',
      stagedEmail: 'octocat@example.com',
    });
    expect(written).not.toContain('github-provider-access-token');
    expect(written).not.toContain('raw-session-token');
    expect(written).not.toContain('raw-refresh-token');
    expect(written).not.toContain('oas_raw_state');
  });

  it('cleans the same-directory temporary file when atomic replacement fails', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-atomic-persist-'));
    const occupiedTarget = path.join(dir, 'occupied');
    await mkdir(occupiedTarget);

    await expect(persistDatabase(emptyDatabase(), occupiedTarget)).rejects.toThrow();
    expect(await readdir(dir)).toEqual(['occupied']);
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
    const project = await app.createSeedProject(owner.id, {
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
      tokenHash: hashToken('invtok_legacy_owner'),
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

describe('invite bearer persistence', () => {
  it('writes only a digest and migrates legacy raw invite rows on load', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-invite-persist-'));
    const file = path.join(dir, 'app.json');
    const rawToken = 'invtok_legacy_bearer';
    const legacy = {
      ...emptyDatabase(),
      users: [],
      projectInvites: [
        {
          id: 'inv_legacy',
          projectId: 'prj_legacy',
          email: 'legacy@example.com',
          role: 'MEMBER',
          token: rawToken,
          createdAt: 1,
          createdByUserId: 'usr_owner',
          expiresAt: 2,
          acceptedAt: null,
          acceptedByUserId: null,
          revokedAt: null,
        },
      ],
    };
    await writeFile(file, JSON.stringify(legacy));

    const loaded = await loadDatabase(file);
    expect(loaded.projectInvites[0]).toMatchObject({ tokenHash: hashToken(rawToken) });
    expect(loaded.projectInvites[0]).not.toHaveProperty('token');
    const rewritten = await readFile(file, 'utf8');
    expect(rewritten).not.toContain(rawToken);
    expect(JSON.parse(rewritten).projectInvites[0]).toMatchObject({
      tokenHash: hashToken(rawToken),
    });
  });

  it('never serializes the raw token returned by invite creation', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-invite-created-'));
    const file = path.join(dir, 'app.json');
    const app = new MultiplayerApp(emptyDatabase());
    const owner = await app.createLocalUser({
      email: 'owner@example.com',
      username: 'persistowner',
      displayName: 'Owner',
      password: 'password123',
    });
    const invitee = await app.createLocalUser({
      email: 'invitee@example.com',
      username: 'persistinvitee',
      displayName: 'Invitee',
      password: 'password123',
    });
    const project = await app.createSeedProject(owner.id, {
      name: 'Persist',
      slug: 'persist-invite',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const invite = await app.inviteToProject(owner.id, project.id, invitee.email);
    expect(invite).not.toHaveProperty('tokenHash');
    await persistDatabase(app.db, file);
    const written = await readFile(file, 'utf8');
    expect(written).not.toContain(invite.token);
    expect(JSON.parse(written).projectInvites[0]).toMatchObject({
      tokenHash: hashToken(invite.token),
    });
  });

  it('rejects an invite row without either a stored hash or a legacy bearer', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-invite-invalid-'));
    const file = path.join(dir, 'app.json');
    const invalid = {
      ...emptyDatabase(),
      projectInvites: [
        {
          id: 'inv_invalid',
          projectId: 'prj_invalid',
          email: 'invalid@example.com',
          role: 'MEMBER',
          createdAt: 1,
          createdByUserId: 'usr_owner',
          expiresAt: 2,
          acceptedAt: null,
          acceptedByUserId: null,
          revokedAt: null,
        },
      ],
    };

    await expect(persistDatabase(invalid as PersistedDatabase, file)).rejects.toThrow(
      'Project invite is missing its token hash',
    );
  });

  it('rejects empty legacy bearers and malformed stored digests during hydration', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-invite-hydrate-invalid-'));
    const invite = {
      id: 'inv_invalid',
      projectId: 'prj_invalid',
      email: 'invalid@example.com',
      role: 'MEMBER',
      createdAt: 1,
      createdByUserId: 'usr_owner',
      expiresAt: 2,
      acceptedAt: null,
      acceptedByUserId: null,
      revokedAt: null,
    };
    const emptyTokenFile = path.join(dir, 'empty-token.json');
    await writeFile(
      emptyTokenFile,
      JSON.stringify({ ...emptyDatabase(), projectInvites: [{ ...invite, token: '' }] }),
    );
    await expect(loadDatabase(emptyTokenFile)).rejects.toThrow(
      'Project invite has invalid credential material',
    );

    const malformedHashFile = path.join(dir, 'malformed-hash.json');
    await writeFile(
      malformedHashFile,
      JSON.stringify({ ...emptyDatabase(), projectInvites: [{ ...invite, tokenHash: 'not-a-digest' }] }),
    );
    await expect(loadDatabase(malformedHashFile)).rejects.toThrow(
      'Project invite has invalid credential material',
    );

    const recoverableLegacyFile = path.join(dir, 'recoverable-legacy.json');
    await writeFile(
      recoverableLegacyFile,
      JSON.stringify({
        ...emptyDatabase(),
        projectInvites: [{ ...invite, token: 'legacy-raw-token', tokenHash: 'not-a-digest' }],
      }),
    );
    await expect(loadDatabase(recoverableLegacyFile)).resolves.toMatchObject({
      projectInvites: [{ tokenHash: hashToken('legacy-raw-token') }],
    });
    const recovered = await readFile(recoverableLegacyFile, 'utf8');
    expect(recovered).not.toContain('legacy-raw-token');
    expect(JSON.parse(recovered).projectInvites[0]).toMatchObject({
      tokenHash: hashToken('legacy-raw-token'),
    });
  });

  it('fails closed without overwriting an existing corrupt database', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-persist-corrupt-'));
    const file = path.join(dir, 'app.json');
    const corrupt = '{"projectInvites": [not-json]}';
    await writeFile(file, corrupt);

    await expect(createFileBackedApp(file)).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe(corrupt);
  });

  it('seeds a new database only when the backing file is missing', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mp-persist-missing-'));
    const file = path.join(dir, 'app.json');

    const app = await createFileBackedApp(file);
    const persisted = JSON.parse(await readFile(file, 'utf8')) as PersistedDatabase;
    expect(app.db.users.length).toBeGreaterThan(0);
    expect(persisted.users).toHaveLength(app.db.users.length);
  });
});
