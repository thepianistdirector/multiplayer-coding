import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INVITE_TTL_MS, JOIN_LINK_TTL_MS, REAUTH_WINDOW_MS } from '../src/auth/constants.js';
import { MultiplayerApp } from '../src/app.js';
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
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE invites SET expires_at = 0 WHERE id = $1', [expiring.id]);
    } else {
      vi.setSystemTime(new Date(Date.now() + INVITE_TTL_MS + 1));
    }
    await expect(app.acceptInvite(member.id, expiring.token)).rejects.toMatchObject(generic);
    vi.useRealTimers();

    const once = await app.inviteToProject(owner.id, project.id, member.email);
    await app.acceptInvite(member.id, once.token);
    await expect(app.acceptInvite(member.id, once.token)).rejects.toMatchObject(generic);

    const mismatch = await app.inviteToProject(owner.id, project.id, member.email);
    await expect(app.acceptInvite(outsider.id, mismatch.token)).rejects.toMatchObject(generic);
  });

  it('creates, joins, revokes, and expires join links; rejects PRIVATE creation', async () => {
    const { app, owner, member, outsider } = await trio();
    const unlisted = await app.createSeedProject(owner.id, {
      name: 'Hidden',
      slug: 'hidden-proj',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'UNLISTED',
      kind: 'OPEN_SOURCE',
    });
    const created = await app.createProjectJoinLink(owner.id, unlisted.id);
    expect(created.token).toBeTruthy();
    const joined = await app.joinProjectByLink(member.id, created.token);
    expect(joined.projectSlug).toBe('hidden-proj');
    expect(joined.member.role).toBe('MEMBER');
    const again = await app.joinProjectByLink(member.id, created.token);
    expect(again.member.userId).toBe(member.id);

    await app.revokeProjectJoinLink(owner.id, unlisted.id, created.id);
    await expect(app.joinProjectByLink(outsider.id, created.token)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const revokedAt = (await app.listProjectJoinLinks(owner.id, unlisted.id)).find(
      (item) => item.id === created.id,
    )?.revokedAt;
    expect(revokedAt).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 25));
    // Revoking twice records one death, not the later of two. In-memory overwrote the
    // stamp on every call while Postgres updates only while it is null, so the same two
    // calls left the backends disagreeing about when the link stopped working.
    await app.revokeProjectJoinLink(owner.id, unlisted.id, created.id);
    expect(
      (await app.listProjectJoinLinks(owner.id, unlisted.id)).find(
        (item) => item.id === created.id,
      )?.revokedAt,
    ).toBe(revokedAt);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const expiring = await app.createProjectJoinLink(owner.id, unlisted.id);
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE project_join_links SET expires_at = 0 WHERE id = $1', [
        expiring.id,
      ]);
    } else {
      vi.setSystemTime(new Date(Date.now() + JOIN_LINK_TTL_MS + 1));
    }
    await expect(app.joinProjectByLink(outsider.id, expiring.token)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.useRealTimers();

    const privateProject = await app.createSeedProject(owner.id, {
      name: 'Priv',
      slug: 'priv-proj',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'PRIVATE',
      kind: 'PRIVATE_COMMERCIAL',
    });
    await expect(app.createProjectJoinLink(owner.id, privateProject.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await expect(app.requestToJoin(member.id, privateProject.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('handles join requests: approve, deny, idempotent pending, and outsider denial', async () => {
    const { app, owner, member, outsider, project } = await trio();
    const first = await app.requestToJoin(member.id, project.id, { message: 'hi' });
    const again = await app.requestToJoin(member.id, project.id, { message: 'again' });
    expect(again.id).toBe(first.id);

    const ownerSession = await app.signIn(owner.email, password);
    const listed = await app.listJoinRequests(owner.id, project.id);
    expect(listed.map((item) => item.id).sort()).toEqual([first.id].sort());
    const approved = await app.approveJoinRequest(ownerSession.token, first.id);
    expect(approved.status).toBe('APPROVED');
    const notificationsBeforeReplay = await app.inbox(owner.id);
    await expect(app.requestToJoin(member.id, project.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });
    expect(await app.inbox(owner.id)).toEqual(notificationsBeforeReplay);
    // setMemberRole 404s for non-members, so a successful no-op role set proves membership.
    await app.reauthenticate(ownerSession.token, password);
    const memberRow = await app.setMemberRole(ownerSession.token, project.id, member.id, 'MEMBER');
    expect(memberRow.userId).toBe(member.id);

    const deniedReq = await app.requestToJoin(outsider.id, project.id);
    const denied = await app.denyJoinRequest(ownerSession.token, deniedReq.id);
    expect(denied.status).toBe('DENIED');

    await expect(app.listJoinRequests(outsider.id, project.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const outsiderSession = await app.signIn(outsider.email, password);
    await expect(app.approveJoinRequest(outsiderSession.token, deniedReq.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Not found',
    });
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

    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query(
        'UPDATE sessions SET reauthenticated_at = 0 WHERE user_id = $1',
        [owner.id],
      );
    } else {
      vi.setSystemTime(origin + REAUTH_WINDOW_MS + 1);
    }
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

  it('does not let a project ADMIN smuggle sponsorship through grantBuilder', async () => {
    const { app, owner, member, outsider, project } = await trio();
    const adminInvite = await app.inviteToProject(owner.id, project.id, member.email, 'ADMIN');
    await app.acceptInvite(member.id, adminInvite.token);
    await app.joinCommunity(outsider.id, project.id);

    const runtimeGrant = app.grantBuilder as unknown as (
      actorId: string,
      projectId: string,
      userId: string,
      sponsored: boolean,
    ) => ReturnType<typeof app.grantBuilder>;
    const granted = await runtimeGrant.call(app, member.id, project.id, outsider.id, true);
    expect(granted.role).toBe('BUILDER');
    expect(granted.sponsored).toBe(false);
    await expect(app.sponsorBuilder(member.id, project.id, outsider.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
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

  it('keeps decided join requests terminal and allows a fresh request after denial', async () => {
    const { app, owner, member, project } = await trio();
    const ownerSession = await app.signIn(owner.email, password);
    const first = await app.requestToJoin(member.id, project.id);
    const denied = await app.denyJoinRequest(ownerSession.token, first.id);
    expect(denied.status).toBe('DENIED');
    await expect(app.approveJoinRequest(ownerSession.token, first.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const second = await app.requestToJoin(member.id, project.id);
    expect(second.id).not.toBe(first.id);
    expect(second.status).toBe('PENDING');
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

  it('collapses unauthorized and nonexistent invite/request mutations', async () => {
    const { app, owner, member, outsider, project } = await trio();
    const invite = await app.inviteToProject(owner.id, project.id, member.email);
    const inviteError = { code: 'NOT_FOUND', message: 'Invite not found' };
    await expect(app.revokeInvite(outsider.id, invite.id)).rejects.toMatchObject(inviteError);
    await expect(app.revokeInvite(outsider.id, 'inv_missing')).rejects.toMatchObject(inviteError);

    const link = await app.createProjectJoinLink(owner.id, project.id);
    const linkError = { code: 'NOT_FOUND', message: 'Join link not found' };
    await expect(
      app.revokeProjectJoinLink(outsider.id, project.id, link.id),
    ).rejects.toMatchObject(linkError);
    await expect(
      app.revokeProjectJoinLink(outsider.id, project.id, 'pjl_missing'),
    ).rejects.toMatchObject(linkError);

    const pending = await app.requestToJoin(member.id, project.id);
    const outsiderSession = await app.signIn(outsider.email, password);
    const requestError = { code: 'NOT_FOUND', message: 'Not found' };
    await expect(app.approveJoinRequest(outsiderSession.token, pending.id)).rejects.toMatchObject(
      requestError,
    );
    await expect(
      app.approveJoinRequest(outsiderSession.token, 'jr_missing'),
    ).rejects.toMatchObject(requestError);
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
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE invites SET expires_at = 0 WHERE id = $1', [expired.id]);
    } else {
      vi.setSystemTime(new Date(Date.now() + INVITE_TTL_MS + 1));
    }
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

  it('lets a join-link holder request to join an UNLISTED project', async () => {
    const { app, owner, outsider } = await trio();
    const unlisted = await app.createSeedProject(owner.id, {
      name: 'Quiet',
      slug: 'quiet-proj',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'UNLISTED',
      kind: 'OPEN_SOURCE',
    });
    await expect(app.requestToJoin(outsider.id, unlisted.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const link = await app.createProjectJoinLink(owner.id, unlisted.id);
    const request = await app.requestToJoin(outsider.id, unlisted.id, { linkToken: link.token });
    expect(request.status).toBe('PENDING');
  });

  it('validates invite roles and join-link durations at the public boundary', async () => {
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
    for (const expiresInMs of [0, -1, 30 * 24 * 60 * 60 * 1000 + 1]) {
      await expect(
        app.createProjectJoinLink(owner.id, project.id, { expiresInMs }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
  });

  it('requires ACTIVE projects across every admission path and inactive status', async () => {
    const { app, owner, member, outsider } = await trio();
    const ownerSession = await app.signIn(owner.email, password);
    await app.reauthenticate(ownerSession.token, password);
    for (const status of ['DRAFT', 'PAUSED', 'ARCHIVED'] as const) {
      const project = await app.createSeedProject(owner.id, {
        name: `${status} admission`,
        slug: `${status.toLowerCase()}-admission`,
        tagline: 't',
        descriptionMarkdown: 'd',
        visibility: 'PUBLIC',
        kind: 'OPEN_SOURCE',
      });
      const link = await app.createProjectJoinLink(owner.id, project.id);
      const invite = await app.inviteToProject(owner.id, project.id, outsider.email);
      const pending = await app.requestToJoin(member.id, project.id);
      if (process.env.TEST_PG === '1') {
        await ownerTestPool()!.query('UPDATE projects SET status = $1 WHERE id = $2', [
          status,
          project.id,
        ]);
      } else {
        const stored = (app as MultiplayerApp).db.projects.find((row) => row.id === project.id);
        if (!stored) throw new Error('project missing');
        stored.status = status;
      }
      await expect(app.joinCommunity(outsider.id, project.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Not found',
      });
      await expect(app.joinProjectByLink(outsider.id, link.token)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Not found',
      });
      await expect(app.requestToJoin(outsider.id, project.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Not found',
      });
      await expect(app.acceptInvite(outsider.id, invite.token)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Invite not found',
      });
      await expect(app.approveJoinRequest(ownerSession.token, pending.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        message: 'Not found',
      });
      await expect(app.createProjectJoinLink(owner.id, project.id)).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });
    }
  });

  it('binds Builder notices to durable request and grant transitions', async () => {
    const { app, owner, member, project } = await trio();
    await app.requestBuilder(member.id, project.id);
    await app.requestBuilder(member.id, project.id);
    await app.grantBuilder(owner.id, project.id, member.id);
    await app.grantBuilder(owner.id, project.id, member.id);

    const ownerSession = await app.signIn(owner.email, password);
    await app.reauthenticate(ownerSession.token, password);
    await app.setMemberRole(ownerSession.token, project.id, member.id, 'MEMBER');
    await app.requestBuilder(member.id, project.id);
    await app.grantBuilder(owner.id, project.id, member.id);

    expect(
      (await app.inbox(owner.id)).filter((notice) => notice.body.endsWith('requested Builder access')),
    ).toHaveLength(2);
    expect(
      (await app.inbox(member.id)).filter((notice) => notice.title === 'Builder access granted'),
    ).toHaveLength(2);
    if (process.env.TEST_PG === '1') {
      const rows = await ownerTestPool()!.query<{ status: string; version: number }>(
        `SELECT status,version FROM builder_access_requests
          WHERE project_id=$1 AND user_id=$2 ORDER BY id`,
        [project.id, member.id],
      );
      expect(rows.rows).toEqual([
        { status: 'APPROVED', version: 2 },
        { status: 'APPROVED', version: 2 },
      ]);
    } else {
      expect(
        (app as MultiplayerApp).db.builderAccessRequests.filter(
          (request) => request.projectId === project.id && request.userId === member.id,
        ),
      ).toMatchObject([
        { status: 'APPROVED', version: 2 },
        { status: 'APPROVED', version: 2 },
      ]);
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

  it('terminalizes pending requests when another admission path creates membership', async () => {
    const { app, owner, member, outsider, project } = await trio();
    const inviteRequest = await app.requestToJoin(member.id, project.id);
    const invite = await app.inviteToProject(owner.id, project.id, member.email);
    await app.acceptInvite(member.id, invite.token);
    expect((await app.listJoinRequests(owner.id, project.id)).find(
      (request) => request.id === inviteRequest.id,
    )).toMatchObject({ status: 'APPROVED', decidedByUserId: member.id });

    const unlisted = await app.createSeedProject(owner.id, {
      name: 'Link admission',
      slug: 'link-admission',
      tagline: 't',
      descriptionMarkdown: 'd',
      visibility: 'UNLISTED',
      kind: 'OPEN_SOURCE',
    });
    const link = await app.createProjectJoinLink(owner.id, unlisted.id);
    const linkRequest = await app.requestToJoin(outsider.id, unlisted.id, {
      linkToken: link.token,
    });
    await app.joinProjectByLink(outsider.id, link.token);
    expect((await app.listJoinRequests(owner.id, unlisted.id)).find(
      (request) => request.id === linkRequest.id,
    )).toMatchObject({ status: 'APPROVED', decidedByUserId: outsider.id });
    expect((await app.inbox(outsider.id)).some(
      (notification) => notification.title === 'Join request approved',
    )).toBe(false);
  });
});
