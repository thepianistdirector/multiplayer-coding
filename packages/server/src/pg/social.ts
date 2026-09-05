import {
  DomainError,
  isActiveBuilderRole,
  PROJECT_ROLES,
  type ProjectRole,
} from '@multiplayer/domain';
import {
  INVITE_TTL_MS,
  isTransportSafeEmail,
  normalizeEmail,
} from '../auth/constants.js';
import { createId, now } from '../ids.js';
import type { ProjectInvite, ProjectMember } from '../models.js';
import {
  asEpoch,
  asEpochOrNull,
  externalUnsponsoredBuilderCountPg,
  findProjectMember,
  loadProjectById,
  loadUser,
  mapInvite,
  requestBuilderAccessPg,
  requireCapPg,
  requireViewPg,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { parseQuotaDetail, withActor } from './client.js';

const INVITE_NOT_FOUND = () => new DomainError('NOT_FOUND', 'Invite not found');

type BuilderQuotaKind = 'sponsored' | 'unsponsored';

function isPrivilegeDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === '42501'
  );
}

function builderQuotaKind(error: unknown): BuilderQuotaKind | null {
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

function quotaError(kind: BuilderQuotaKind, used: number, max: number): DomainError {
  if (kind === 'sponsored') {
    return new DomainError('QUOTA_EXCEEDED', 'No sponsored builder slots remaining', { used, max });
  }
  return new DomainError('QUOTA_EXCEEDED', 'Unsponsored Active Builder limit reached', {
    used,
    max,
    resolution: ['get_sponsored', 'upgrade_builder_plus'],
  });
}

function mapInviteRow(row: Record<string, unknown>): ProjectInvite {
  const invite = mapInvite(row);
  if (typeof row.created_by_user_id === 'string') invite.createdByUserId = row.created_by_user_id;
  if (row.expires_at != null) invite.expiresAt = asEpoch(row.expires_at);
  invite.acceptedAt = asEpochOrNull(row.accepted_at);
  invite.acceptedByUserId = typeof row.accepted_by_user_id === 'string' ? row.accepted_by_user_id : null;
  invite.revokedAt = asEpochOrNull(row.revoked_at);
  return { ...invite, token: '' };
}

async function hasLiveInviteForEmail(
  tx: PoolClient,
  projectId: string,
  _email: string,
): Promise<boolean> {
  const result = await tx.query<{ has_matching_project_invite: boolean }>(
    'SELECT has_matching_project_invite($1, $2)',
    [projectId, 'MEMBER'],
  );
  return result.rows[0]?.has_matching_project_invite === true;
}

export async function followProject(ctx: PgContext, userId: string, projectId: string): Promise<void> {
  await withActor(ctx.pool, userId, async (tx) => {
    const project = await loadProjectById(tx, projectId);
    if (project.visibility !== 'PUBLIC') await requireViewPg(tx, userId, project);
    await tx.query(
      `INSERT INTO follows (project_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [projectId, userId],
    );
  });
}

export async function unfollowProject(ctx: PgContext, userId: string, projectId: string): Promise<void> {
  await withActor(ctx.pool, userId, async (tx) => {
    const project = await loadProjectById(tx, projectId);
    if (project.visibility !== 'PUBLIC') await requireViewPg(tx, userId, project);
    await tx.query('DELETE FROM follows WHERE project_id = $1 AND user_id = $2', [projectId, userId]);
  });
}

export async function isFollowingProject(ctx: PgContext, userId: string, projectId: string): Promise<boolean> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadProjectById(tx, projectId);
    if (project.visibility !== 'PUBLIC') await requireViewPg(tx, userId, project);
    const result = await tx.query(
      'SELECT 1 FROM follows WHERE project_id = $1 AND user_id = $2',
      [projectId, userId],
    );
    return result.rows.length > 0;
  });
}

export async function joinCommunity(
  ctx: PgContext,
  userId: string,
  projectId: string,
): Promise<ProjectMember | undefined> {
  return withActor(ctx.pool, userId, (tx) => joinCommunityTx(tx, userId, projectId));
}

export async function inviteToProject(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  email: string,
  role: ProjectRole = 'MEMBER',
): Promise<ProjectInvite> {
  return withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadProjectById(tx, projectId);
    await requireCapPg(tx, actorId, projectId, 'project.invite');
    if (project.archivedAt != null || project.status === 'ARCHIVED') {
      throw new DomainError('INVALID_STATE', 'Archived projects cannot be invited to');
    }
    // Ownership is never grantable through invites (parity with
    // MultiplayerApp). Runs after the capability gate so unauthorized callers
    // see the same collapsed errors on both backends.
    if (role === 'OWNER') {
      throw new DomainError('INVALID_STATE', 'Cannot invite as owner');
    }
    if (!(PROJECT_ROLES as readonly string[]).includes(role)) {
      throw new DomainError('INVALID_STATE', 'Invalid project role');
    }
    if (isActiveBuilderRole(role)) {
      await requireCapPg(tx, actorId, projectId, 'project.manage_roles');
    }
    if (role === 'SPONSOR') {
      await requireCapPg(tx, actorId, projectId, 'treasury.manage');
    }
    const normalizedEmail = normalizeEmail(email);
    if (!isTransportSafeEmail(normalizedEmail)) {
      throw new DomainError('INVALID_INPUT', 'Invalid invite email');
    }
    const createdAt = now();
    const id = createId('inv');
    const minted = await tx.query(
      'SELECT * FROM mint_project_invite($1, $2, $3, $4, $5, $6, $7)',
      [
        id,
        projectId,
        normalizedEmail,
        role,
        actorId,
        createdAt,
        createdAt + INVITE_TTL_MS,
      ],
    );
    const row = minted.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('INVALID_STATE', 'Invite mint failed');
    return {
      id: String(row.out_id),
      projectId: String(row.out_project_id),
      email: String(row.out_email),
      role,
      token: String(row.out_token),
      createdAt: asEpoch(row.out_created_at),
      createdByUserId: String(row.out_created_by_user_id),
      expiresAt: asEpoch(row.out_expires_at),
      acceptedAt: null,
      acceptedByUserId: null,
      revokedAt: null,
    };
  });
}

export async function acceptInvite(
  ctx: PgContext,
  userId: string,
  token: string,
): Promise<ProjectInvite> {
  return withActor(ctx.pool, userId, async (tx) => {
    const consumed = await tx
      .query('SELECT * FROM consume_project_invite($1, $2)', [token, userId])
      .catch((error: unknown) => {
        if (isPrivilegeDenied(error)) throw INVITE_NOT_FOUND();
        if (builderQuotaKind(error) !== 'unsponsored') throw error;
        const quota = parseQuotaDetail(error);
        if (!quota) throw error;
        throw quotaError('unsponsored', quota.used, quota.max);
      });
    const consumedRow = consumed.rows[0] as Record<string, unknown> | undefined;
    if (!consumedRow) throw INVITE_NOT_FOUND();
    return { ...mapInviteRow(consumedRow), token };
  });
}

export async function requestBuilder(
  ctx: PgContext,
  userId: string,
  projectId: string,
): Promise<{ status: 'requested' }> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadProjectById(tx, projectId);
    await requireViewPg(tx, userId, project);
    await joinCommunityTx(tx, userId, projectId);
    try {
      await requestBuilderAccessPg(tx, userId, projectId);
    } catch (error) {
      if (isPrivilegeDenied(error)) throw new DomainError('NOT_FOUND', 'Not found');
      throw error;
    }
    return { status: 'requested' as const };
  });
}

export async function grantBuilder(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  userId: string,
): Promise<ProjectMember> {
  return withActor(ctx.pool, actorId, (tx) => grantBuilderTx(tx, actorId, projectId, userId, false));
}

export async function sponsorBuilder(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  userId: string,
): Promise<ProjectMember> {
  return withActor(ctx.pool, actorId, (tx) => grantBuilderTx(tx, actorId, projectId, userId, true));
}

export async function externalUnsponsoredBuilderCount(
  ctx: PgContext,
  userId: string,
): Promise<number> {
  return withActor(ctx.pool, userId, (tx) => externalUnsponsoredBuilderCountPg(tx, userId));
}

async function joinCommunityTx(
  tx: PoolClient,
  userId: string,
  projectId: string,
): Promise<ProjectMember | undefined> {
  let project;
  try {
    project = await loadProjectById(tx, projectId);
  } catch (error) {
    if (error instanceof DomainError && error.code === 'NOT_FOUND') {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
    throw error;
  }
  if (
    project.archivedAt != null ||
    project.status !== 'ACTIVE'
  ) {
    throw new DomainError('NOT_FOUND', 'Not found');
  }
  if (project.visibility === 'PRIVATE') {
    const user = await loadUser(tx, userId);
    const invited = await hasLiveInviteForEmail(tx, projectId, user.email);
    if (!invited && project.ownerUserId !== userId) {
      throw new DomainError('NOT_FOUND', 'Not found');
    }
  } else if (project.visibility === 'UNLISTED') {
    // Exact parity with MultiplayerApp.joinCommunity: requireView, whose
    // access input is live-invite filtered in projectAccessFor.
    await requireViewPg(tx, userId, project);
  }
  const existing = await findProjectMember(tx, projectId, userId);
  if (!existing) {
    try {
      await tx.query('SELECT join_project_community($1, $2, $3)', [projectId, userId, now()]);
    } catch (error) {
      if (isPrivilegeDenied(error)) throw new DomainError('NOT_FOUND', 'Not found');
      throw error;
    }
  }
  return (await findProjectMember(tx, projectId, userId)) ?? undefined;
}

async function grantBuilderTx(
  tx: PoolClient,
  actorId: string,
  projectId: string,
  userId: string,
  sponsored: boolean,
): Promise<ProjectMember> {
  const project = await loadProjectById(tx, projectId);
  await requireCapPg(tx, actorId, projectId, 'project.manage_roles');
  if (sponsored) await requireCapPg(tx, actorId, projectId, 'billing.manage');
  if (project.ownerUserId === userId) {
    throw new DomainError('INVALID_STATE', 'Cannot change the owner role');
  }
  await tx
    .query('SELECT grant_project_builder($1, $2, $3, $4, $5)', [
      projectId,
      userId,
      actorId,
      sponsored,
      now(),
    ])
    .catch((error: unknown) => {
      const kind = builderQuotaKind(error);
      if (!kind) {
        if (isPrivilegeDenied(error)) {
          throw new DomainError('INVALID_STATE', 'Project must be active to grant Builder access');
        }
        throw error;
      }
      const quota = parseQuotaDetail(error);
      if (!quota) throw error;
      throw quotaError(kind, quota.used, quota.max);
    });
  const updated = await findProjectMember(tx, projectId, userId);
  if (!updated) throw new DomainError('NOT_FOUND', 'Member not found');
  return updated;
}
