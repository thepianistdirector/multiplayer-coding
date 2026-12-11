import {
  DomainError,
  isActiveBuilderRole,
  normalizeUsername,
  type ProjectRole,
} from '@multiplayer/domain';
import { REAUTH_WINDOW_MS } from '../auth/constants.js';
import { reauthRequiredError } from '../auth/errors.js';
import { hashToken } from '../auth/tokens.js';
import { now } from '../ids.js';
import type { ProjectMember, User } from '../models.js';
import {
  findProjectMember,
  loadProjectById,
  loadProjectBySlug,
  lookupSessionUser,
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
