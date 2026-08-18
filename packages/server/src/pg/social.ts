import {
  assertExternalBuilderQuota,
  DomainError,
  numericEntitlement,
  type ProjectRole,
} from '@multiplayer/domain';
import { createId, now } from '../ids.js';
import type { ProjectInvite, ProjectMember } from '../models.js';
import {
  countSponsoredBuilders,
  externalUnsponsoredBuilderCountPg,
  findProjectMember,
  loadProjectById,
  loadUser,
  lookupInviteByToken,
  lookupUserByEmail,
  notifyMaintainersPg,
  projectEntitlementsPg,
  requireCapPg,
  requireViewPg,
  userNumericEntitlementPg,
  writeNotification,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor } from './client.js';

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
    // Ownership is never grantable through invites (parity with
    // MultiplayerApp). Runs after the capability gate so unauthorized callers
    // see the same collapsed errors on both backends.
    if (role === 'OWNER') {
      throw new DomainError('INVALID_STATE', 'Cannot invite as owner');
    }
    const invite: ProjectInvite = {
      id: createId('inv'),
      projectId,
      email,
      role,
      token: createId('invtok'),
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO invites (id, project_id, email, role, token, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [invite.id, invite.projectId, invite.email, invite.role, invite.token, invite.createdAt],
    );
    const invited = await lookupUserByEmail(tx, email);
    if (invited) {
      await writeNotification(
        tx,
        invited.id,
        'Project invitation',
        `You were invited to ${project.name}. Joining is free.`,
      );
    }
    return invite;
  });
}

export async function acceptInvite(
  ctx: PgContext,
  userId: string,
  token: string,
): Promise<ProjectInvite> {
  return withActor(ctx.pool, userId, async (tx) => {
    const invite = await lookupInviteByToken(tx, token);
    // Legacy OWNER-role invites (pre-guard rows) must never mint an owner.
    if (!invite || invite.role === 'OWNER') throw new DomainError('NOT_FOUND', 'Invite not found');
    const user = await loadUser(tx, userId);
    if (user.email !== invite.email) throw new DomainError('FORBIDDEN', 'Invite email mismatch');
    const existing = await findProjectMember(tx, invite.projectId, userId);
    if (!existing) {
      await tx.query(
        `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
         VALUES ($1, $2, $3, false, $4)`,
        [invite.projectId, userId, invite.role, now()],
      );
    }
    return invite;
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
    const user = await loadUser(tx, userId);
    await notifyMaintainersPg(tx, projectId, `${user.displayName} requested Builder access`);
    return { status: 'requested' as const };
  });
}

export async function grantBuilder(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  userId: string,
  sponsored = false,
): Promise<ProjectMember> {
  return withActor(ctx.pool, actorId, (tx) =>
    grantBuilderTx(tx, actorId, projectId, userId, sponsored),
  );
}

export async function sponsorBuilder(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  userId: string,
): Promise<ProjectMember> {
  return withActor(ctx.pool, actorId, async (tx) => {
    await requireCapPg(tx, actorId, projectId, 'billing.manage');
    const sponsoredUsed = await countSponsoredBuilders(tx, projectId);
    const max = numericEntitlement(
      await projectEntitlementsPg(tx, projectId),
      'sponsored_builder_slots',
      0,
    );
    if (sponsoredUsed >= max) {
      throw new DomainError('QUOTA_EXCEEDED', 'No sponsored builder slots remaining', {
        used: sponsoredUsed,
        max,
      });
    }
    return grantBuilderTx(tx, actorId, projectId, userId, true);
  });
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
  const project = await loadProjectById(tx, projectId);
  if (project.visibility === 'PRIVATE') {
    const user = await loadUser(tx, userId);
    const invited = await tx.query(
      'SELECT 1 FROM invites WHERE project_id = $1 AND email = $2 LIMIT 1',
      [projectId, user.email],
    );
    if ((invited.rowCount ?? 0) === 0 && project.ownerUserId !== userId) {
      throw new DomainError('FORBIDDEN', 'Private projects require an invitation');
    }
  } else if (project.visibility === 'UNLISTED') {
    await requireViewPg(tx, userId, project);
  }
  const existing = await findProjectMember(tx, projectId, userId);
  if (!existing) {
    const createdAt = now();
    await tx.query(
      `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
       VALUES ($1, $2, 'MEMBER', false, $3)`,
      [projectId, userId, createdAt],
    );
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
  if (!(await findProjectMember(tx, projectId, userId))) {
    await joinCommunityTx(tx, userId, projectId);
  }
  const member = await findProjectMember(tx, projectId, userId);
  if (!member) throw new DomainError('NOT_FOUND', 'Member not found');
  if (project.ownerUserId !== userId && !sponsored) {
    const unsponsored = await externalUnsponsoredBuilderCountPg(tx, userId);
    const max = (await userNumericEntitlementPg(tx, userId, 'max_external_active_builder')) ?? 3;
    assertExternalBuilderQuota({
      unsponsoredExternalBuilderCount: unsponsored,
      effective: {
        numeric: { max_external_active_builder: max },
        flags: {},
        grants: [],
      },
      sponsored: false,
    });
  }
  await tx.query(
    `UPDATE project_members SET role = 'BUILDER', sponsored = $3
     WHERE project_id = $1 AND user_id = $2`,
    [projectId, userId, sponsored],
  );
  await writeNotification(
    tx,
    userId,
    'Builder access granted',
    `You can now pledge work on ${project.name}.`,
  );
  const updated = await findProjectMember(tx, projectId, userId);
  if (!updated) throw new DomainError('NOT_FOUND', 'Member not found');
  return updated;
}
