import {
  DomainError,
  isActiveBuilderRole,
  normalizeUsername,
  type ProjectRole,
} from '@multiplayer/domain';
import { JOIN_LINK_TTL_MS, REAUTH_WINDOW_MS } from '../auth/constants.js';
import { reauthRequiredError } from '../auth/errors.js';
import { hashToken } from '../auth/tokens.js';
import { createId, now } from '../ids.js';
import type { JoinRequest, ProjectMember, User } from '../models.js';
import type { ProjectJoinLinkSummary } from '../query-types.js';
import {
  asEpoch,
  asEpochOrNull,
  findProjectMember,
  loadProjectById,
  loadProjectBySlug,
  loadUser,
  lookupSessionUser,
  mapProjectMember,
  requireCapPg,
  requireViewPg,
  setActor,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { parseQuotaDetail, withActor } from './client.js';

function isPrivilegeDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === '42501'
  );
}

function memberQuotaKind(error: unknown): 'sponsored' | 'unsponsored' | null {
  if (
    typeof error !== 'object' ||
    error === null ||
    !('code' in error) ||
    (error as { code?: unknown }).code !== 'P0001' ||
    !('message' in error)
  ) {
    return null;
  }
  const message = (error as { message?: unknown }).message;
  if (message === 'unsponsored active builder quota exceeded') return 'unsponsored';
  if (message === 'sponsored builder quota exceeded') return 'sponsored';
  return null;
}

function mapJoinRequest(row: Record<string, unknown>): JoinRequest {
  const status = row.status;
  if (status !== 'PENDING' && status !== 'APPROVED' && status !== 'DENIED') {
    throw new DomainError('INVALID_STATE', 'Invalid join request status');
  }
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    userId: String(row.user_id),
    message: typeof row.message === 'string' ? row.message : '',
    status,
    createdAt: asEpoch(row.created_at),
    decidedAt: asEpochOrNull(row.decided_at),
    decidedByUserId: typeof row.decided_by_user_id === 'string' ? row.decided_by_user_id : null,
  };
}

async function requireSessionUser(tx: PoolClient, sessionToken: string): Promise<User> {
  const user = await lookupSessionUser(tx, sessionToken);
  if (!user) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  return user;
}

async function requireRecentReauthPg(
  tx: PoolClient,
  sessionToken: string,
  _userId: string,
): Promise<void> {
  const result = await tx.query<{ session_has_recent_reauth: boolean }>(
    'SELECT session_has_recent_reauth($1)',
    [hashToken(sessionToken)],
  );
  if (result.rows[0]?.session_has_recent_reauth !== true) throw reauthRequiredError();
}

async function withSessionActor<T>(
  ctx: PgContext,
  sessionToken: string,
  fn: (tx: PoolClient, actor: User) => Promise<T>,
): Promise<T> {
  return withActor(ctx.pool, null, async (tx) => {
    const actor = await requireSessionUser(tx, sessionToken);
    await setActor(tx, actor.id);
    return fn(tx, actor);
  });
}

/** Only the owner changes who maintains a project. The database function enforces the same rule. */
async function changeCoMaintainer(
  ctx: PgContext,
  actorId: string,
  projectSlug: string,
  maintainer: boolean,
  findUserId: (tx: PoolClient) => Promise<string>,
): Promise<void> {
  await withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadProjectBySlug(tx, projectSlug);
    await requireViewPg(tx, actorId, project);
    // Checked before anyone is looked up, so nobody else learns anything from the answer.
    if (project.ownerUserId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the project owner can change maintainers');
    }
    if (project.archivedAt != null || project.status === 'ARCHIVED') {
      throw new DomainError('INVALID_STATE', 'Archived projects cannot be changed');
    }
    const userId = await findUserId(tx);
    if (userId === project.ownerUserId) {
      throw new DomainError('INVALID_STATE', 'The owner’s role cannot be changed');
    }
    await tx.query('SELECT set_project_co_maintainer($1, $2, $3, $4, $5)', [
      project.id, userId, actorId, maintainer, now(),
    ]);
  });
}

export function addCoMaintainer(ctx: PgContext, actorId: string, projectSlug: string, username: string): Promise<void> {
  return changeCoMaintainer(ctx, actorId, projectSlug, true, async (tx) => {
    const found = await tx.query<{ id: string }>('SELECT id FROM lookup_public_profile($1)', [
      normalizeUsername(username.trim().replace(/^@/, '')),
    ]);
    const userId = found.rows[0]?.id;
    if (!userId) throw new DomainError('NOT_FOUND', 'No Tanduna account has that username');
    return userId;
  });
}

/** By user id: a username can change hands between loading the page and pressing Remove. */
export function removeCoMaintainer(ctx: PgContext, actorId: string, projectSlug: string, userId: string): Promise<void> {
  return changeCoMaintainer(ctx, actorId, projectSlug, false, async () => userId);
}

export async function revokeInvite(ctx: PgContext, actorId: string, inviteId: string): Promise<void> {
  await withActor(ctx.pool, actorId, async (tx) => {
    try {
      const result = await tx.query<{ revoke_project_invite: boolean }>(
        'SELECT revoke_project_invite($1, $2, $3)',
        [inviteId, actorId, now()],
      );
      if (result.rows[0]?.revoke_project_invite !== true) {
        throw new DomainError('NOT_FOUND', 'Invite not found');
      }
    } catch (error) {
      if (isPrivilegeDenied(error)) {
        throw new DomainError('NOT_FOUND', 'Invite not found');
      }
      throw error;
    }
  });
}

export async function createProjectJoinLink(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  input?: { expiresInMs?: number },
): Promise<{ id: string; token: string; expiresAt: number }> {
  return withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadProjectById(tx, projectId);
    await requireCapPg(tx, actorId, projectId, 'project.invite');
    if (project.visibility === 'PRIVATE') {
      throw new DomainError('INVALID_STATE', 'Private projects are invite-only');
    }
    if (project.archivedAt != null || project.status !== 'ACTIVE') {
      throw new DomainError('INVALID_STATE', 'Project cannot create join links in its current state');
    }
    const duration = input?.expiresInMs ?? JOIN_LINK_TTL_MS;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 30 * 24 * 60 * 60 * 1000) {
      throw new DomainError('INVALID_INPUT', 'Join link duration must be between 1ms and 30 days');
    }
    const createdAt = now();
    const expiresAt = createdAt + duration;
    const id = createId('pjl');
    const minted = await tx.query<{
      out_token: string;
      out_created_at: string | number;
      out_expires_at: string | number;
    }>(
      'SELECT * FROM mint_project_join_link($1, $2, $3, $4, $5)',
      [
        id,
        projectId,
        actorId,
        createdAt,
        expiresAt,
      ],
    );
    const row = minted.rows[0];
    if (!row?.out_token) throw new DomainError('INVALID_STATE', 'Join link mint failed');
    return { id, token: row.out_token, expiresAt: asEpoch(row.out_expires_at) };
  });
}

export async function revokeProjectJoinLink(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  linkId: string,
): Promise<void> {
  await withActor(ctx.pool, actorId, async (tx) => {
    try {
      const result = await tx.query<{ revoke_project_join_link: boolean }>(
        'SELECT revoke_project_join_link($1, $2, $3, $4)',
        [linkId, projectId, actorId, now()],
      );
      if (result.rows[0]?.revoke_project_join_link !== true) {
        throw new DomainError('NOT_FOUND', 'Join link not found');
      }
    } catch (error) {
      if (isPrivilegeDenied(error)) throw new DomainError('NOT_FOUND', 'Join link not found');
      throw error;
    }
  });
}

export async function listProjectJoinLinks(
  ctx: PgContext,
  actorId: string,
  projectId: string,
): Promise<ProjectJoinLinkSummary[]> {
  return withActor(ctx.pool, actorId, async (tx) => {
    await loadProjectById(tx, projectId);
    await requireCapPg(tx, actorId, projectId, 'project.invite');
    const result = await tx.query(
      `SELECT id, project_id, created_by_user_id, created_at, expires_at, revoked_at
       FROM project_join_links
       WHERE project_id = $1
       ORDER BY created_at ASC, id ASC`,
      [projectId],
    );
    return (result.rows as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      createdByUserId: String(row.created_by_user_id),
      createdAt: asEpoch(row.created_at),
      expiresAt: asEpoch(row.expires_at),
      revokedAt: asEpochOrNull(row.revoked_at),
    }));
  });
}

export async function joinProjectByLink(
  ctx: PgContext,
  userId: string,
  token: string,
): Promise<{ member: ProjectMember; projectSlug: string }> {
  return withActor(ctx.pool, userId, async (tx) => {
    await loadUser(tx, userId);
    let result;
    try {
      result = await tx.query('SELECT * FROM join_project_by_link($1, $2, $3, $4)', [
        token,
        userId,
        0,
        0,
      ]);
    } catch (error) {
      if (isPrivilegeDenied(error)) throw new DomainError('NOT_FOUND', 'Not found');
      throw error;
    }
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Not found');
    return {
      member: mapProjectMember({
        project_id: row.out_project_id,
        user_id: row.out_user_id,
        role: row.out_role,
        sponsored: row.out_sponsored,
        created_at: row.out_created_at,
      }),
      projectSlug: String(row.out_project_slug),
    };
  });
}

export async function requestToJoin(
  ctx: PgContext,
  userId: string,
  projectId: string,
  input?: { message?: string; linkToken?: string },
): Promise<JoinRequest> {
  return withActor(ctx.pool, userId, async (tx) => {
    await loadUser(tx, userId);
    const id = createId('jnr');
    const message = input?.message ?? '';
    try {
      const inserted = await tx.query(
        'SELECT * FROM insert_join_request_guarded($1, $2, $3, $4, $5)',
        [id, userId, projectId, message, input?.linkToken ?? null],
      );
      const row = inserted.rows[0] as Record<string, unknown> | undefined;
      if (!row) throw new DomainError('NOT_FOUND', 'Not found');
      return mapJoinRequest({
        id: row.out_id,
        project_id: row.out_project_id,
        user_id: row.out_user_id,
        message: row.out_message,
        status: row.out_status,
        created_at: row.out_created_at,
        decided_at: row.out_decided_at,
        decided_by_user_id: row.out_decided_by_user_id,
      });
    } catch (error) {
      if (isPrivilegeDenied(error)) throw new DomainError('NOT_FOUND', 'Not found');
      throw error;
    }
  });
}

export async function listJoinRequests(
  ctx: PgContext,
  actorId: string,
  projectId: string,
): Promise<JoinRequest[]> {
  return withActor(ctx.pool, actorId, async (tx) => {
    await loadProjectById(tx, projectId);
    await requireCapPg(tx, actorId, projectId, 'project.manage_roles');
    const result = await tx.query(
      `SELECT * FROM join_requests WHERE project_id = $1`,
      [projectId],
    );
    return (result.rows as Record<string, unknown>[])
      .map(mapJoinRequest)
      .sort((left, right) => {
        if (left.status === 'PENDING' && right.status !== 'PENDING') return -1;
        if (left.status !== 'PENDING' && right.status === 'PENDING') return 1;
        return left.createdAt - right.createdAt || left.id.localeCompare(right.id);
      });
  });
}

async function decideJoinRequest(
  tx: PoolClient,
  actor: User,
  requestId: string,
  status: 'APPROVED' | 'DENIED',
): Promise<JoinRequest> {
  let updated;
  try {
    updated = await tx.query('SELECT * FROM decide_join_request_guarded($1, $2, $3)', [
      requestId,
      status,
      actor.id,
    ]);
  } catch (error) {
    if (isPrivilegeDenied(error)) {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
    throw error;
  }
  const updatedRow = updated.rows[0] as Record<string, unknown> | undefined;
  if (!updatedRow) throw new DomainError('NOT_FOUND', 'Not found');
  return mapJoinRequest(updatedRow);
}

export async function approveJoinRequest(
  ctx: PgContext,
  sessionToken: string,
  requestId: string,
): Promise<JoinRequest> {
  return withSessionActor(ctx, sessionToken, (tx, actor) =>
    decideJoinRequest(tx, actor, requestId, 'APPROVED'),
  );
}

export async function denyJoinRequest(
  ctx: PgContext,
  sessionToken: string,
  requestId: string,
): Promise<JoinRequest> {
  return withSessionActor(ctx, sessionToken, (tx, actor) =>
    decideJoinRequest(tx, actor, requestId, 'DENIED'),
  );
}

export async function setMemberRole(
  ctx: PgContext,
  sessionToken: string,
  projectId: string,
  userId: string,
  role: ProjectRole,
): Promise<ProjectMember> {
  return withSessionActor(ctx, sessionToken, async (tx, actor) => {
    const project = await loadProjectById(tx, projectId);
    await requireCapPg(tx, actor.id, projectId, 'project.manage_roles');
    await requireRecentReauthPg(tx, sessionToken, actor.id);
    const member = await findProjectMember(tx, projectId, userId);
    if (!member) throw new DomainError('NOT_FOUND', 'Member not found');
    if (project.ownerUserId === userId && role !== 'OWNER') {
      throw new DomainError('INVALID_STATE', 'Cannot change the owner role');
    }
    if (role === 'OWNER' && project.ownerUserId !== userId) {
      throw new DomainError('INVALID_STATE', 'Cannot grant ownership');
    }
    if (
      project.ownerUserId !== userId &&
      isActiveBuilderRole(role) &&
      !isActiveBuilderRole(member.role)
    ) {
      if (member.sponsored) {
        await requireCapPg(tx, actor.id, projectId, 'billing.manage');
      }
    }
    const updatedResult = await tx
      .query<{ set_project_member_role_guarded: boolean }>(
        'SELECT set_project_member_role_guarded($1, $2, $3, $4, $5, $6, $7)',
        [projectId, userId, role, actor.id, hashToken(sessionToken), now(), REAUTH_WINDOW_MS],
      )
      .catch((error: unknown) => {
        const kind = memberQuotaKind(error);
        const quota = parseQuotaDetail(error);
        if (!kind && isPrivilegeDenied(error)) {
          throw new DomainError('INVALID_STATE', 'Project must be active to grant Builder access');
        }
        if (kind && !quota) throw error;
        if (kind === 'sponsored') {
          throw new DomainError('QUOTA_EXCEEDED', 'No sponsored builder slots remaining', {
            used: quota!.used,
            max: quota!.max,
          });
        }
        if (kind === 'unsponsored') {
          throw new DomainError('QUOTA_EXCEEDED', 'Unsponsored Active Builder limit reached', {
            used: quota!.used,
            max: quota!.max,
            resolution: ['get_sponsored', 'upgrade_builder_plus'],
          });
        }
        throw error;
      });
    if (updatedResult.rows[0]?.set_project_member_role_guarded !== true) {
      throw new DomainError('NOT_FOUND', 'Member not found');
    }
    const updated = await findProjectMember(tx, projectId, userId);
    if (!updated) throw new DomainError('NOT_FOUND', 'Member not found');
    return updated;
  });
}

export async function removeMember(
  ctx: PgContext,
  sessionToken: string,
  projectId: string,
  userId: string,
): Promise<void> {
  await withSessionActor(ctx, sessionToken, async (tx, actor) => {
    const project = await loadProjectById(tx, projectId);
    // Authorization gates run before any membership/owner disclosure so an
    // unauthorized caller cannot probe membership or owner identity by id.
    if (actor.id !== userId) {
      await requireCapPg(tx, actor.id, projectId, 'project.manage_roles');
      await requireRecentReauthPg(tx, sessionToken, actor.id);
    }
    const member = await findProjectMember(tx, projectId, userId);
    if (!member) throw new DomainError('NOT_FOUND', 'Member not found');
    if (project.ownerUserId === userId) {
      throw new DomainError('INVALID_STATE', 'Cannot remove the project owner');
    }
    const removed = await tx.query<{ remove_project_member_guarded: boolean }>(
      'SELECT remove_project_member_guarded($1, $2, $3, $4, $5, $6)',
      [projectId, userId, actor.id, hashToken(sessionToken), now(), REAUTH_WINDOW_MS],
    );
    if (removed.rows[0]?.remove_project_member_guarded !== true) {
      throw new DomainError('NOT_FOUND', 'Member not found');
    }
  });
}
