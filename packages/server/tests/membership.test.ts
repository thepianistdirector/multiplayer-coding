import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashToken } from '../src/auth/tokens.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

afterEach(() => {
  vi.useRealTimers();
});

const password = 'password123';

async function trio() {
  const app = await createTestApp();
  const owner = await app.createLocalUser({
    email: 'owner@local.test',
    username: 'owneruser',
    displayName: 'Owner',
    password,
  });
  const member = await app.createLocalUser({
    email: 'member@local.test',
    username: 'memberuser',
    displayName: 'Member',
    password,
  });
  const outsider = await app.createLocalUser({
    email: 'out@local.test',
    username: 'outsideruser',
    displayName: 'Out',
    password,
  });
  const project = await app.createSeedProject(owner.id, {
    name: 'Pub',
    slug: 'pub-proj',
    tagline: 't',
    descriptionMarkdown: 'd',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  return { app, owner, member, outsider, project };
}

describe('membership', () => {
  it('enforces invite expiry, single-use, revoke, and email mismatch with one generic error', async () => {
    const { app, owner, member, outsider, project } = await trio();
    const generic = { code: 'NOT_FOUND', message: 'Invite not found' };

    const revoked = await app.inviteToProject(owner.id, project.id, outsider.email);
    await app.revokeInvite(owner.id, revoked.id);
    await expect(app.acceptInvite(outsider.id, revoked.token)).rejects.toMatchObject(generic);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const expiring = await app.inviteToProject(owner.id, project.id, member.email);
    await ownerTestPool()!.query('UPDATE invites SET expires_at = 0 WHERE id = $1', [expiring.id]);
    await expect(app.acceptInvite(member.id, expiring.token)).rejects.toMatchObject(generic);
    vi.useRealTimers();

    const once = await app.inviteToProject(owner.id, project.id, member.email);
    await app.acceptInvite(member.id, once.token);
    await expect(app.acceptInvite(member.id, once.token)).rejects.toMatchObject(generic);

    const mismatch = await app.inviteToProject(owner.id, project.id, member.email);
    await expect(app.acceptInvite(outsider.id, mismatch.token)).rejects.toMatchObject(generic);
  });

  it('protects setMemberRole and removeMember with caps, reauth, and owner rules', async () => {
    const { app, owner, member, outsider, project } = await trio();
    await app.joinCommunity(member.id, project.id);
    const ownerSession = await app.signIn(owner.email, password);
    const memberSession = await app.signIn(member.email, password);

    await expect(
      app.setMemberRole(ownerSession.token, project.id, member.id, 'BUILDER'),
    ).rejects.toMatchObject({ code: 'REAUTH_REQUIRED' });
    await expect(
      app.setMemberRole(memberSession.token, project.id, member.id, 'BUILDER'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    vi.useFakeTimers({ toFake: ['Date'] });
    const origin = Date.now();
    vi.setSystemTime(origin);
    await app.reauthenticate(ownerSession.token, password);
    const promoted = await app.setMemberRole(ownerSession.token, project.id, member.id, 'BUILDER');
    expect(promoted.role).toBe('BUILDER');
    await expect(
      app.setMemberRole(ownerSession.token, project.id, owner.id, 'BUILDER'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(
      app.setMemberRole(ownerSession.token, project.id, member.id, 'OWNER'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });

    await ownerTestPool()!.query(
        'UPDATE sessions SET reauthenticated_at = 0 WHERE user_id = $1',
        [owner.id],
      );
    await expect(
      app.removeMember(ownerSession.token, project.id, member.id),
    ).rejects.toMatchObject({ code: 'REAUTH_REQUIRED' });
    await app.reauthenticate(ownerSession.token, password);
    await app.removeMember(ownerSession.token, project.id, member.id);
    vi.useRealTimers();
    await app.joinCommunity(member.id, project.id);
    await app.removeMember(memberSession.token, project.id, member.id);
    await expect(app.removeMember(ownerSession.token, project.id, owner.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    // Authorization is checked before member existence: a plain member probing
    // another user gets FORBIDDEN, never a membership oracle.
    await expect(
      app.removeMember(memberSession.token, project.id, outsider.id),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await app.reauthenticate(ownerSession.token, password);
    await expect(
      app.removeMember(ownerSession.token, project.id, outsider.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('rejects OWNER-role invites', async () => {
    const { app, owner, outsider, project } = await trio();
    await expect(
      app.inviteToProject(owner.id, project.id, outsider.email, 'OWNER'),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    // The capability gate fires before the role check: an unauthorized caller
    // gets the same FORBIDDEN it would get for any role, on both backends.
    await expect(
      app.inviteToProject(outsider.id, project.id, 'x@local.test', 'OWNER'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('meters ADMIN and REVIEWER invite roles as active external capacity', async () => {
    const { app, owner, member, project } = await trio();
    const projects = [project];
    const owners = [owner];
    for (const suffix of ['two', 'three', 'four']) {
      const nextOwner = await app.createLocalUser({
        email: `owner-${suffix}@local.test`,
        username: `owner${suffix}`,
        displayName: `Owner ${suffix}`,
        password,
      });
      owners.push(nextOwner);
      projects.push(
        await app.createSeedProject(nextOwner.id, {
          name: `Project ${suffix}`,
          slug: `active-role-${suffix}`,
          tagline: 't',
          descriptionMarkdown: 'd',
          visibility: 'PUBLIC',
          kind: 'OPEN_SOURCE',
        }),
      );
    }
    const adminInvite = await app.inviteToProject(owner.id, project.id, member.email, 'ADMIN');
    await app.acceptInvite(member.id, adminInvite.token);
    const reviewerInvite = await app.inviteToProject(
      owners[1]!.id,
      projects[1]!.id,
      member.email,
      'REVIEWER',
    );
    await app.acceptInvite(member.id, reviewerInvite.token);
    const maintainerInvite = await app.inviteToProject(
      owners[2]!.id,
      projects[2]!.id,
      member.email,
      'MAINTAINER',
    );
    await app.acceptInvite(member.id, maintainerInvite.token);
    const overflowing = await app.inviteToProject(
      owners[3]!.id,
      projects[3]!.id,
      member.email,
      'BUILDER',
    );
    await expect(app.acceptInvite(member.id, overflowing.token)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
    expect(overflowing.acceptedAt).toBeNull();
  });

  it('returns detached invite and notification records without changing replay state', async () => {
    const { app, owner, member, project } = await trio();
    const invited = await app.inviteToProject(owner.id, project.id, member.email);
    const originalToken = invited.token;
    invited.email = 'mutated@local.test';
    invited.token = 'mutated';
    invited.revokedAt = Date.now();

    const before = await app.inbox(member.id);
    expect(before).toHaveLength(1);
    before[0]!.title = 'forged';
    before[0]!.read = true;
    expect((await app.inbox(member.id))[0]).toMatchObject({
      title: 'Project invitation',
      read: false,
    });

    const accepted = await app.acceptInvite(member.id, originalToken);
    accepted.acceptedAt = null;
    accepted.acceptedByUserId = null;
    await expect(app.acceptInvite(member.id, originalToken)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Invite not found',
    });
  });

  it('collapses unauthorized and nonexistent invite mutations', async () => {
    const { app, owner, member, outsider, project } = await trio();
    const invite = await app.inviteToProject(owner.id, project.id, member.email);
    const inviteError = { code: 'NOT_FOUND', message: 'Invite not found' };
    await expect(app.revokeInvite(outsider.id, invite.id)).rejects.toMatchObject(inviteError);
    await expect(app.revokeInvite(outsider.id, 'inv_missing')).rejects.toMatchObject(inviteError);
  });

  it('stops dead invites from addressing joinCommunity on both visibilities', async () => {
    const { app, owner, member, outsider } = await trio();
    const unlisted = await app.createSeedProject(owner.id, {
      name: 'Shy',
      slug: 'shy-proj',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'UNLISTED',
      kind: 'OPEN_SOURCE',
    });
    const privateProject = await app.createSeedProject(owner.id, {
      name: 'Sealed',
      slug: 'sealed-proj',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PRIVATE',
      kind: 'PRIVATE_COMMERCIAL',
    });

    // Expired invite: no UNLISTED addressability.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const expired = await app.inviteToProject(owner.id, unlisted.id, member.email);
    await ownerTestPool()!.query('UPDATE invites SET expires_at = 0 WHERE id = $1', [expired.id]);
    await expect(app.joinCommunity(member.id, unlisted.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.useRealTimers();

    // Revoked invite: no PRIVATE addressability.
    const revoked = await app.inviteToProject(owner.id, privateProject.id, outsider.email);
    await app.revokeInvite(owner.id, revoked.id);
    await expect(app.joinCommunity(outsider.id, privateProject.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });
    await expect(app.joinCommunity(outsider.id, 'prj_missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });

    // A live invite still addresses both.
    await app.inviteToProject(owner.id, unlisted.id, member.email);
    const joined = await app.joinCommunity(member.id, unlisted.id);
    expect(joined?.userId).toBe(member.id);
  });

  it('validates invite roles and emails at the public boundary', async () => {
    const { app, owner, outsider, project } = await trio();
    await expect(
      app.inviteToProject(owner.id, project.id, outsider.email, 'WIZARD' as never),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    for (const email of ['bad\u0000@example.com', 'bad\r\n@example.com', 'missing-at']) {
      await expect(app.inviteToProject(owner.id, project.id, email)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        message: 'Invalid invite email',
      });
    }
  });

  it('requires ACTIVE projects across every admission path and inactive status', async () => {
    const { app, owner, outsider } = await trio();
    for (const status of ['DRAFT', 'PAUSED', 'ARCHIVED'] as const) {
      const project = await app.createSeedProject(owner.id, {
        name: `${status} admission`,
        slug: `${status.toLowerCase()}-admission`,
        tagline: 't',
        descriptionMarkdown: 'd',
        visibility: 'PUBLIC',
        kind: 'OPEN_SOURCE',
      });
      const invite = await app.inviteToProject(owner.id, project.id, outsider.email);
      await ownerTestPool()!.query('UPDATE projects SET status = $1 WHERE id = $2', [
          status,
          project.id,
        ]);
      await expect(app.joinCommunity(outsider.id, project.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Not found',
      });
      await expect(app.acceptInvite(outsider.id, invite.token)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Invite not found',
      });
    }
  });

  it('unconditionally hashes 64-hex legacy invite bearers at the 0026 boundary', async () => {
    const migration = await readFile(
      new URL('../../db/migrations/0026_wave2_credential_and_admission_authority.sql', import.meta.url),
      'utf8',
    );
    const upgrade = migration.match(/UPDATE public\.invites i[\s\S]*?;/)?.[0];
    expect(upgrade).toBeTruthy();
    expect(upgrade).toContain("digest(pg_catalog.convert_to(i.token,'UTF8'),'sha256')");
    expect(upgrade).not.toMatch(/\bWHERE\b/);
    expect(migration.match(/UPDATE public\.invites i\s+SET token=/g)).toHaveLength(1);
    expect(migration.indexOf('UPDATE public.invites i')).toBeLessThan(
      migration.indexOf('INSERT INTO public.invites('),
    );
    const rawLegacyBearer = 'a'.repeat(64);
    expect(hashToken(rawLegacyBearer)).not.toBe(rawLegacyBearer);
  });

});
