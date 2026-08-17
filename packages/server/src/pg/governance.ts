import {
  assertBuildSlotQuota,
  capacityPassExpiry,
  DomainError,
  hashTaskRevision,
  invalidatePledgeOnRevisionChange,
  transitionBuildSlot,
  transitionProposal,
  AUTHOR_TYPES,
  BUILD_SLOT_STATUSES,
  PLEDGE_STATUSES,
  PROPOSAL_STATUSES,
  TASK_STATUSES,
  type AuthorType,
  type BuildSlotStatus,
  type PledgeStatus,
  type ProposalStatus,
  type TaskRevisionFields,
  type TaskStatus,
} from '@multiplayer/domain';
import { createId, now } from '../ids.js';
import type { BuildSlot, Message, Project, Proposal, Task } from '../models.js';
import type {
  ProjectBuildSlotListView,
  ProjectHomeView,
  ProjectProposalListView,
  ProjectTaskListView,
  ScopedBuildSlotView,
  ScopedChannelView,
  ScopedProposalView,
  ScopedTaskView,
} from '../query-types.js';
import {
  toProposalSummary,
  toRunSummary,
  toRunnerSummary,
  toSlotSummary,
  toTaskSummary,
} from '../query-types.js';
import {
  asEpoch,
  asEpochOrNull,
  assertChildVisibleByGuc,
  insertGrantsFromPlan,
  isUniqueViolation,
  loadPublicProfiles,
  loadVisibleProjectBySlug,
  projectEntitlementsPg,
  projectOrgCapabilitiesPg,
  requireCapPg,
  writeAudit,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asTextOrNull(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asText(value, field);
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new DomainError('INVALID_STATE', `Invalid ${field}`);
  }
  return value;
}

function asProposalStatus(value: string): ProposalStatus {
  if ((PROPOSAL_STATUSES as readonly string[]).includes(value)) return value as ProposalStatus;
  throw new DomainError('INVALID_STATE', 'Invalid proposal status');
}

function asTaskStatus(value: string): TaskStatus {
  if ((TASK_STATUSES as readonly string[]).includes(value)) return value as TaskStatus;
  throw new DomainError('INVALID_STATE', 'Invalid task status');
}

function asBuildSlotStatus(value: string): BuildSlotStatus {
  if ((BUILD_SLOT_STATUSES as readonly string[]).includes(value)) return value as BuildSlotStatus;
  throw new DomainError('INVALID_STATE', 'Invalid build slot status');
}

function asPledgeStatus(value: string): PledgeStatus {
  if ((PLEDGE_STATUSES as readonly string[]).includes(value)) return value as PledgeStatus;
  throw new DomainError('INVALID_STATE', 'Invalid pledge status');
}

function asAuthorType(value: string): AuthorType {
  if ((AUTHOR_TYPES as readonly string[]).includes(value)) return value as AuthorType;
  throw new DomainError('INVALID_STATE', 'Invalid author type');
}

function asNetworkPolicy(value: unknown): TaskRevisionFields['networkPolicy'] {
  if (value === 'none' || value === 'restricted' || value === 'full') return value;
  throw new DomainError('INVALID_STATE', 'Invalid network policy');
}

function mapTaskFields(value: unknown): TaskRevisionFields {
  if (!value || typeof value !== 'object') {
    throw new DomainError('INVALID_STATE', 'Invalid task fields');
  }
  const row = value as Record<string, unknown>;
  return {
    title: asText(row.title, 'title'),
    goal: asText(row.goal, 'goal'),
    body: asText(row.body, 'body'),
    acceptanceCriteria: asStringArray(row.acceptanceCriteria, 'acceptanceCriteria'),
    repositoryId: asTextOrNull(row.repositoryId, 'repositoryId'),
    baseSha: asTextOrNull(row.baseSha, 'baseSha'),
    allowedPaths: asStringArray(row.allowedPaths, 'allowedPaths'),
    prohibitedPaths: asStringArray(row.prohibitedPaths, 'prohibitedPaths'),
    requiredCommands: asStringArray(row.requiredCommands, 'requiredCommands'),
    networkPolicy: asNetworkPolicy(row.networkPolicy),
    secretScope: asStringArray(row.secretScope, 'secretScope'),
    maxExecutionPermissions: asStringArray(row.maxExecutionPermissions, 'maxExecutionPermissions'),
    expectedArtifactType: asTextOrNull(row.expectedArtifactType, 'expectedArtifactType'),
  };
}

function mapMessage(row: Record<string, unknown>): Message {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    channelId: asText(row.channel_id, 'channelId'),
    authorUserId: asTextOrNull(row.author_user_id, 'authorUserId'),
    authorType: asAuthorType(asText(row.author_type, 'authorType')),
    body: asText(row.body, 'body'),
    createdAt: asEpoch(row.created_at),
    deletedAt: asEpochOrNull(row.deleted_at),
    nonce: asText(row.nonce, 'nonce'),
  };
}

function mapProposal(row: Record<string, unknown>): Proposal {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    authorUserId: asText(row.author_user_id, 'authorUserId'),
    title: asText(row.title, 'title'),
    body: asText(row.body, 'body'),
    status: asProposalStatus(asText(row.status, 'status')),
    revision: asEpoch(row.revision),
    createdAt: asEpoch(row.created_at),
  };
}

function mapTask(row: Record<string, unknown>): Task {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    title: asText(row.title, 'title'),
    status: asTaskStatus(asText(row.status, 'status')),
    revision: asEpoch(row.revision),
    revisionId: asText(row.revision_id, 'revisionId'),
    revisionHash: asText(row.revision_hash, 'revisionHash'),
    fields: mapTaskFields(row.fields),
    createdAt: asEpoch(row.created_at),
  };
}

function mapBuildSlot(row: Record<string, unknown>): BuildSlot {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    title: asText(row.title, 'title'),
    status: asBuildSlotStatus(asText(row.status, 'status')),
    taskId: asTextOrNull(row.task_id, 'taskId'),
    createdAt: asEpoch(row.created_at),
  };
}

async function loadChannelRow(tx: PoolClient, channelId: string): Promise<Record<string, unknown>> {
  const result = await tx.query('SELECT * FROM lookup_channel_by_id($1)', [channelId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Channel not found');
  if (row.name == null) {
    await assertChildVisibleByGuc(tx, asText(row.project_id, 'projectId'));
    throw new DomainError('NOT_FOUND', 'Channel not found');
  }
  return row;
}

async function loadProposalRow(tx: PoolClient, proposalId: string): Promise<Record<string, unknown>> {
  const result = await tx.query('SELECT * FROM lookup_proposal_by_id($1)', [proposalId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Proposal not found');
  if (row.title == null) {
    await assertChildVisibleByGuc(tx, asText(row.project_id, 'projectId'));
    throw new DomainError('NOT_FOUND', 'Proposal not found');
  }
  return row;
}

async function loadTaskRow(tx: PoolClient, taskId: string): Promise<Record<string, unknown>> {
  const result = await tx.query('SELECT * FROM lookup_task_by_id($1)', [taskId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
  if (row.title == null) {
    await assertChildVisibleByGuc(tx, asText(row.project_id, 'projectId'));
    throw new DomainError('NOT_FOUND', 'Task not found');
  }
  return row;
}

async function findMessageByNonce(
  tx: PoolClient,
  channelId: string,
  nonce: string,
): Promise<Message | null> {
  const result = await tx.query('SELECT * FROM messages WHERE channel_id = $1 AND nonce = $2', [
    channelId,
    nonce,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapMessage(row) : null;
}

export async function postMessage(
  ctx: PgContext,
  userId: string,
  channelId: string,
  body: string,
  nonce = createId('nce'),
): Promise<Message> {
  const { message, created } = await withActor(ctx.pool, userId, async (tx) => {
    const channel = await loadChannelRow(tx, channelId);
    const projectId = asText(channel.project_id, 'projectId');
    await requireCapPg(tx, userId, projectId, 'channel.write');
    const existing = await findMessageByNonce(tx, channelId, nonce);
    if (existing) return { message: existing, created: false };
    const message: Message = {
      id: createId('msg'),
      projectId,
      channelId,
      authorUserId: userId,
      authorType: 'HUMAN',
      body,
      createdAt: now(),
      deletedAt: null,
      nonce,
    };
    try {
      await tx.query(
        `INSERT INTO messages (
           id, project_id, channel_id, author_user_id, author_type, body, created_at, deleted_at, nonce
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          message.id,
          message.projectId,
          message.channelId,
          message.authorUserId,
          message.authorType,
          message.body,
          message.createdAt,
          message.deletedAt,
          message.nonce,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await findMessageByNonce(tx, channelId, nonce);
        if (raced) return { message: raced, created: false };
      }
      throw error;
    }
    return { message, created: true };
  });
  if (created) {
    void ctx.adapters.realtime.publish(`project:${message.projectId}`, 'message.created', message);
  }
  return message;
}

export async function createProposal(
  ctx: PgContext,
  userId: string,
  projectId: string,
  title: string,
  body: string,
): Promise<Proposal> {
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'proposal.create');
    const proposal: Proposal = {
      id: createId('prp'),
      projectId,
      authorUserId: userId,
      title,
      body,
      status: 'DISCUSSION',
      revision: 1,
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO proposals (
         id, project_id, author_user_id, title, body, status, revision, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        proposal.id,
        proposal.projectId,
        proposal.authorUserId,
        proposal.title,
        proposal.body,
        proposal.status,
        proposal.revision,
        proposal.createdAt,
      ],
    );
    return proposal;
  });
}

export async function openVote(ctx: PgContext, userId: string, proposalId: string): Promise<Proposal> {
  return withActor(ctx.pool, userId, async (tx) => {
    const proposal = mapProposal(await loadProposalRow(tx, proposalId));
    await requireCapPg(tx, userId, proposal.projectId, 'proposal.open_vote');
    await tx.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [proposalId]);
    const fresh = mapProposal(await loadProposalRow(tx, proposalId));
    fresh.status = transitionProposal(fresh.status, 'VOTING');
    await tx.query('UPDATE proposals SET status = $2 WHERE id = $1', [proposalId, fresh.status]);
    return fresh;
  });
}

export async function vote(
  ctx: PgContext,
  userId: string,
  proposalId: string,
  option: string,
): Promise<void> {
  await withActor(ctx.pool, userId, async (tx) => {
    const proposal = mapProposal(await loadProposalRow(tx, proposalId));
    await requireCapPg(tx, userId, proposal.projectId, 'channel.write');
    await tx.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [proposalId]);
    const fresh = mapProposal(await loadProposalRow(tx, proposalId));
    if (fresh.status !== 'VOTING') throw new DomainError('INVALID_STATE', 'Proposal is not voting');
    await tx.query(
      `INSERT INTO votes (proposal_id, user_id, option) VALUES ($1, $2, $3)
       ON CONFLICT (proposal_id, user_id) DO UPDATE SET option = EXCLUDED.option`,
      [proposalId, userId, option],
    );
  });
}

export async function decideProposal(
  ctx: PgContext,
  userId: string,
  proposalId: string,
  approved: boolean,
): Promise<Proposal> {
  return withActor(ctx.pool, userId, async (tx) => {
    const proposal = mapProposal(await loadProposalRow(tx, proposalId));
    await requireCapPg(tx, userId, proposal.projectId, 'proposal.decide');
    await tx.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [proposalId]);
    const fresh = mapProposal(await loadProposalRow(tx, proposalId));
    fresh.status = transitionProposal(
      fresh.status,
      approved ? 'DECIDED_APPROVED' : 'DECIDED_REJECTED',
    );
    await tx.query('UPDATE proposals SET status = $2 WHERE id = $1', [proposalId, fresh.status]);
    return fresh;
  });
}

export async function createTask(
  ctx: PgContext,
  userId: string,
  projectId: string,
  fields: TaskRevisionFields,
): Promise<Task> {
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'task.create');
    const revisionId = createId('trev');
    const revisionHash = await hashTaskRevision(fields);
    const task: Task = {
      id: createId('tsk'),
      projectId,
      title: fields.title,
      status: 'READY',
      revision: 1,
      revisionId,
      revisionHash,
      fields,
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO tasks (
         id, project_id, title, status, revision, revision_id, revision_hash, fields, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [
        task.id,
        task.projectId,
        task.title,
        task.status,
        task.revision,
        task.revisionId,
        task.revisionHash,
        JSON.stringify(task.fields),
        task.createdAt,
      ],
    );
    return task;
  });
}

export async function updateTask(
  ctx: PgContext,
  userId: string,
  taskId: string,
  fields: TaskRevisionFields,
): Promise<Task> {
  return withActor(ctx.pool, userId, async (tx) => {
    const task = mapTask(await loadTaskRow(tx, taskId));
    await requireCapPg(tx, userId, task.projectId, 'task.create');
    await tx.query('SELECT id FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
    const nextHash = await hashTaskRevision(fields);
    task.revision += 1;
    task.revisionId = createId('trev');
    task.revisionHash = nextHash;
    task.fields = fields;
    task.title = fields.title;
    await tx.query(
      `UPDATE tasks
       SET title = $2, revision = $3, revision_id = $4, revision_hash = $5, fields = $6::jsonb
       WHERE id = $1`,
      [taskId, task.title, task.revision, task.revisionId, task.revisionHash, JSON.stringify(fields)],
    );
    const pledges = await tx.query<{ id: string; status: string; task_revision_hash: string }>(
      `SELECT id, status, task_revision_hash FROM pledges WHERE task_id = $1`,
      [taskId],
    );
    const revokedAt = now();
    for (const pledge of pledges.rows) {
      const next = invalidatePledgeOnRevisionChange(
        asPledgeStatus(pledge.status),
        pledge.task_revision_hash,
        nextHash,
      );
      if (next === 'INVALIDATED' && pledge.status !== 'INVALIDATED') {
        await tx.query('SELECT invalidate_pledge_revision($1, $2, $3)', [pledge.id, next, revokedAt]);
      }
    }
    return task;
  });
}

export async function activateBuildSlot(
  ctx: PgContext,
  userId: string,
  projectId: string,
  title: string,
  taskId: string | null = null,
): Promise<BuildSlot> {
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'task.assign');
    // SLOT-03: quota check + insert in one transaction. Lock the project row
    // and every build_slot so two activators cannot both pass the cap.
    await tx.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    await tx.query('SELECT id FROM build_slots WHERE project_id = $1 FOR UPDATE', [projectId]);
    const counted = await tx.query<{ lock_project_build_slot_quota: number | string | null }>(
      'SELECT lock_project_build_slot_quota($1)',
      [projectId],
    );
    const lockedCount = counted.rows[0]?.lock_project_build_slot_quota;
    if (lockedCount === null || lockedCount === undefined) {
      throw new DomainError('NOT_FOUND', 'Project not found');
    }
    assertBuildSlotQuota({
      activeQuotaConsumingSlots: asEpoch(lockedCount),
      effective: await projectEntitlementsPg(tx, projectId),
    });
    const slot: BuildSlot = {
      id: createId('slt'),
      projectId,
      title,
      status: transitionBuildSlot('QUEUED', 'ACTIVE'),
      taskId,
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO build_slots (id, project_id, title, status, task_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [slot.id, slot.projectId, slot.title, slot.status, slot.taskId, slot.createdAt],
    );
    return slot;
  });
}

export async function applyCapacityPass(
  ctx: PgContext,
  actorId: string,
  projectId: string,
): Promise<void> {
  await withActor(ctx.pool, actorId, async (tx) => {
    await requireCapPg(tx, actorId, projectId, 'billing.manage');
    await writeAudit(tx, actorId, 'capacity_pass.apply', 'project', projectId);
  });
  const at = now();
  await withService(ctx.servicePool, actorId, (tx) =>
    insertGrantsFromPlan(tx, {
      source: 'capacity_pass',
      planKey: 'capacity_pass',
      subjectType: 'project',
      subjectId: projectId,
      startsAt: at,
      expiresAt: capacityPassExpiry(at),
    }),
  );
}

export async function getScopedTask(
  ctx: PgContext,
  projectSlug: string,
  taskId: string,
  userId: string | null,
): Promise<{ project: Project; task: Task }> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, userId);
    const result = await tx.query('SELECT * FROM tasks WHERE id = $1 AND project_id = $2', [
      taskId,
      project.id,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
    return { project, task: mapTask(row) };
  });
}

export async function getScopedProposal(
  ctx: PgContext,
  projectSlug: string,
  proposalId: string,
  userId: string | null,
): Promise<{ project: Project; proposal: Proposal }> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, userId);
    const result = await tx.query('SELECT * FROM proposals WHERE id = $1 AND project_id = $2', [
      proposalId,
      project.id,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Proposal not found');
    return { project, proposal: mapProposal(row) };
  });
}

export async function getScopedBuildSlot(
  ctx: PgContext,
  projectSlug: string,
  slotId: string,
  userId: string | null,
): Promise<{ project: Project; slot: BuildSlot }> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, userId);
    const result = await tx.query('SELECT * FROM build_slots WHERE id = $1 AND project_id = $2', [
      slotId,
      project.id,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Build slot not found');
    return { project, slot: mapBuildSlot(row) };
  });
}

export async function listProjectHome(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectHomeView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const slots = await tx.query('SELECT * FROM build_slots WHERE project_id = $1', [project.id]);
    const runs = await tx.query('SELECT * FROM runs WHERE project_id = $1', [project.id]);
    const members = await tx.query('SELECT 1 FROM project_members WHERE project_id = $1', [
      project.id,
    ]);
    return {
      project,
      slots: (slots.rows as Record<string, unknown>[]).map((row) => toSlotSummary(mapBuildSlot(row))),
      runs: (runs.rows as Record<string, unknown>[]).map((row) => toRunSummary(mapRunRow(row))),
      memberCount: members.rowCount ?? 0,
    };
  });
}

export async function listProjectTasks(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectTaskListView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM tasks WHERE project_id = $1', [project.id]);
    return {
      project,
      tasks: (result.rows as Record<string, unknown>[]).map((row) => toTaskSummary(mapTask(row))),
    };
  });
}

export async function getScopedChannel(
  ctx: PgContext,
  projectSlug: string,
  channelId: string,
  viewerId: string | null,
): Promise<ScopedChannelView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const channelResult = await tx.query(
      'SELECT id, name FROM channels WHERE id = $1 AND project_id = $2',
      [channelId, project.id],
    );
    const channel = channelResult.rows[0] as { id: string; name: string } | undefined;
    if (!channel) throw new DomainError('NOT_FOUND', 'Channel not found');
    const messageRows = await tx.query('SELECT * FROM messages WHERE channel_id = $1 ORDER BY created_at', [
      channel.id,
    ]);
    const messages = (messageRows.rows as Record<string, unknown>[]).map(mapMessage);
    const authorIds = messages
      .map((message) => message.authorUserId)
      .filter((id): id is string => Boolean(id));
    const names = await loadPublicProfiles(tx, authorIds);
    return {
      project,
      channel: { id: channel.id, name: channel.name },
      messages: messages.map((message) => ({
        id: message.id,
        body: message.body,
        authorType: message.authorType,
        authorDisplayName: message.authorUserId
          ? (names.get(message.authorUserId) ?? message.authorType)
          : message.authorType,
      })),
    };
  });
}

export async function getScopedTaskView(
  ctx: PgContext,
  projectSlug: string,
  taskId: string,
  viewerId: string | null,
): Promise<ScopedTaskView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const taskResult = await tx.query('SELECT * FROM tasks WHERE id = $1 AND project_id = $2', [
      taskId,
      project.id,
    ]);
    const taskRow = taskResult.rows[0] as Record<string, unknown> | undefined;
    if (!taskRow) throw new DomainError('NOT_FOUND', 'Task not found');
    const task = mapTask(taskRow);
    const pledges = await tx.query<{
      id: string;
      status: string;
      adapter: string;
      task_revision_hash: string;
    }>(
      'SELECT id, status, adapter, task_revision_hash FROM pledges WHERE task_id = $1',
      [task.id],
    );
    const runners = viewerId
      ? await tx.query(
          `SELECT id, name, status, ownership FROM runners
           WHERE owner_user_id = $1 OR project_id = $2`,
          [viewerId, project.id],
        )
      : { rows: [] };
    return {
      project,
      task: toTaskSummary(task),
      pledges: pledges.rows.map((pledge) => ({
        id: pledge.id,
        status: pledge.status,
        adapter: pledge.adapter,
        taskRevisionHash: pledge.task_revision_hash,
      })),
      runners: (runners.rows as Record<string, unknown>[]).map((row) =>
        toRunnerSummary({
          id: asText(row.id, 'id'),
          name: asText(row.name, 'name'),
          status: asText(row.status, 'status'),
          ownership: asText(row.ownership, 'ownership'),
        }),
      ),
    };
  });
}

export async function listProjectProposals(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectProposalListView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM proposals WHERE project_id = $1', [project.id]);
    return {
      project,
      proposals: (result.rows as Record<string, unknown>[]).map((row) =>
        toProposalSummary(mapProposal(row)),
      ),
    };
  });
}

export async function getScopedProposalView(
  ctx: PgContext,
  projectSlug: string,
  proposalId: string,
  viewerId: string | null,
): Promise<ScopedProposalView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM proposals WHERE id = $1 AND project_id = $2', [
      proposalId,
      project.id,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Proposal not found');
    const proposal = mapProposal(row);
    const voteRows = await tx.query<{ proposal_id: string; user_id: string; option: string }>(
      'SELECT proposal_id, user_id, option FROM votes WHERE proposal_id = $1',
      [proposal.id],
    );
    const votes = voteRows.rows.map((vote) => ({
      proposalId: vote.proposal_id,
      userId: vote.user_id,
      option: vote.option,
    }));
    const canMaintain = viewerId
      ? (await projectOrgCapabilitiesPg(tx, viewerId, project)).has('proposal.decide')
      : false;
    return {
      project,
      proposal: toProposalSummary(proposal),
      votes,
      yes: votes.filter((vote) => vote.option === 'yes').length,
      no: votes.filter((vote) => vote.option === 'no').length,
      canMaintain,
    };
  });
}

export async function listProjectBuildSlots(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectBuildSlotListView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM build_slots WHERE project_id = $1', [project.id]);
    const slots = (result.rows as Record<string, unknown>[]).map((row) =>
      toSlotSummary(mapBuildSlot(row)),
    );
    const active = slots.filter(
      (slot) => slot.status === 'ACTIVE' || slot.status === 'PAUSED' || slot.status === 'IN_REVIEW',
    );
    const max = (await projectEntitlementsPg(tx, project.id)).numeric.active_build_slots ?? 5;
    return { project, slots, activeCount: active.length, max };
  });
}

export async function getScopedBuildSlotView(
  ctx: PgContext,
  projectSlug: string,
  slotId: string,
  viewerId: string | null,
): Promise<ScopedBuildSlotView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const slotResult = await tx.query('SELECT * FROM build_slots WHERE id = $1 AND project_id = $2', [
      slotId,
      project.id,
    ]);
    const slotRow = slotResult.rows[0] as Record<string, unknown> | undefined;
    if (!slotRow) throw new DomainError('NOT_FOUND', 'Build slot not found');
    const slot = mapBuildSlot(slotRow);
    const taskRow = slot.taskId
      ? ((await tx.query('SELECT * FROM tasks WHERE id = $1', [slot.taskId])).rows[0] as
          | Record<string, unknown>
          | undefined)
      : undefined;
    const runs = await tx.query('SELECT * FROM runs WHERE project_id = $1 AND task_id = $2', [
      slot.projectId,
      slot.taskId,
    ]);
    return {
      project,
      slot: toSlotSummary(slot),
      task: taskRow ? toTaskSummary(mapTask(taskRow)) : null,
      runs: (runs.rows as Record<string, unknown>[]).map((row) => toRunSummary(mapRunRow(row))),
    };
  });
}

function mapRunRow(row: Record<string, unknown>) {
  return {
    id: asText(row.id, 'id'),
    status: asText(row.status, 'status'),
    branch: asTextOrNull(row.branch, 'branch'),
    projectId: asText(row.project_id, 'projectId'),
    runnerId: asText(row.runner_id, 'runnerId'),
    pullRequestId: asTextOrNull(row.pull_request_id, 'pullRequestId'),
    taskId: asText(row.task_id, 'taskId'),
  };
}
