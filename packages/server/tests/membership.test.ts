import { afterEach, describe, expect, it, vi } from 'vitest';
import { INVITE_TTL_MS, JOIN_LINK_TTL_MS, REAUTH_WINDOW_MS } from '../src/auth/constants.js';
import { createTestApp } from './helpers/test-app.js';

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
  const project = await app.createProject(owner.id, {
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
    vi.setSystemTime(new Date(Date.now() + INVITE_TTL_MS + 1));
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
    const unlisted = await app.createProject(owner.id, {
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

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const expiring = await app.createProjectJoinLink(owner.id, unlisted.id);
    vi.setSystemTime(new Date(Date.now() + JOIN_LINK_TTL_MS + 1));
    await expect(app.joinProjectByLink(outsider.id, expiring.token)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.useRealTimers();

    const privateProject = await app.createProject(owner.id, {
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
      code: 'FORBIDDEN',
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

    vi.setSystemTime(origin + REAUTH_WINDOW_MS + 1);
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

  it('lets a join-link holder request to join an UNLISTED project', async () => {
    const { app, owner, outsider } = await trio();
    const unlisted = await app.createProject(owner.id, {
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
});
