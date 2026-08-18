import type { ProjectRole } from '@multiplayer/domain';
import type { JoinRequest, ProjectMember } from '../models.js';
import type { ProjectJoinLinkSummary } from '../query-types.js';
import type { PgContext } from './client.js';
import { notImplemented } from './not-implemented.js';

export async function revokeInvite(_ctx: PgContext, _actorId: string, _inviteId: string): Promise<void> {
  notImplemented('revokeInvite');
}

export async function createProjectJoinLink(
  _ctx: PgContext,
  _actorId: string,
  _projectId: string,
  _input?: { expiresInMs?: number },
): Promise<{ id: string; token: string; expiresAt: number }> {
  notImplemented('createProjectJoinLink');
}

export async function revokeProjectJoinLink(
  _ctx: PgContext,
  _actorId: string,
  _projectId: string,
  _linkId: string,
): Promise<void> {
  notImplemented('revokeProjectJoinLink');
}

export async function listProjectJoinLinks(
  _ctx: PgContext,
  _actorId: string,
  _projectId: string,
): Promise<ProjectJoinLinkSummary[]> {
  notImplemented('listProjectJoinLinks');
}

export async function joinProjectByLink(
  _ctx: PgContext,
  _userId: string,
  _token: string,
): Promise<{ member: ProjectMember; projectSlug: string }> {
  notImplemented('joinProjectByLink');
}

export async function requestToJoin(
  _ctx: PgContext,
  _userId: string,
  _projectId: string,
  _input?: { message?: string; linkToken?: string },
): Promise<JoinRequest> {
  notImplemented('requestToJoin');
}

export async function listJoinRequests(
  _ctx: PgContext,
  _actorId: string,
  _projectId: string,
): Promise<JoinRequest[]> {
  notImplemented('listJoinRequests');
}

export async function approveJoinRequest(
  _ctx: PgContext,
  _sessionToken: string,
  _requestId: string,
): Promise<JoinRequest> {
  notImplemented('approveJoinRequest');
}

export async function denyJoinRequest(
  _ctx: PgContext,
  _sessionToken: string,
  _requestId: string,
): Promise<JoinRequest> {
  notImplemented('denyJoinRequest');
}

export async function setMemberRole(
  _ctx: PgContext,
  _sessionToken: string,
  _projectId: string,
  _userId: string,
  _role: ProjectRole,
): Promise<ProjectMember> {
  notImplemented('setMemberRole');
}

export async function removeMember(
  _ctx: PgContext,
  _sessionToken: string,
  _projectId: string,
  _userId: string,
): Promise<void> {
  notImplemented('removeMember');
}
