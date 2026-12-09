import { loadMessageMentions } from './message-mentions.js';
import { requireNotSuperseded } from '../task-supersession.js';
import { approvedOptionForDecision, decidedStatus } from '../proposal-decision.js';
import * as taskPublications from './task-publications.js';
import { getProjectRepositoryConnection } from './source-control.js';
import {
  assertBuildSlotQuota,
  capabilitiesForProjectRole,
  DomainError,
  executionRelevantChanged,
  hashTaskRevision,
  invalidatePledgeOnRevisionChange,
  normalizePollPolicy,
  normalizeProposalAnalysisUpdate,
  normalizeProposalPoll,
  snapshotPollVoters,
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
  type PollAdvisoryInput,
  type PollMode,
  type PollVoterSnapshot,
  type PollWeightPolicyInput,
  type ProposalAnalysisUpdateInput,
  type ProposalPollInput,
  type ProposalStatus,
  type TaskRevisionFields,
  type TaskStatus,
} from '@multiplayer/domain';
import { createId, now } from '../ids.js';
import { capturePollAnalytics } from '../analytics.js';
import type { BuildSlot, Message, Project, Proposal, ProposalOption, Task, TaskModelRequirement, TaskReleaseReceipt } from '../models.js';
import { requireClaimablePublicationState, requireClosedPrerequisites, normalizeTaskNote, normalizeTaskModelRequirement, requireCurrentTaskModelRequirement } from '../task-claims.js';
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
  findProjectMember,
  loadPublicProfiles,
  loadProjectById,
  loadVisibleProjectBySlug,
  mapProjectMember,
  projectEntitlementsPg,
  projectOrgCapabilitiesPg,
  requireCapPg,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { createTaskWorkBrief, type TaskWorkBrief } from '../task-work-brief.js';
import { withActor, withService } from './client.js';
import { questGauntletSettingsFor } from './gauntlet-settings.js';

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

function asPollMode(value: string): PollMode {
  if (value === 'LEGACY_EQUAL' || value === 'SNAPSHOT_WEIGHTED') return value;
  throw new DomainError('INVALID_STATE', 'Invalid poll mode');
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

export function mapMessage(row: Record<string, unknown>): Message {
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
    threadRootId: asTextOrNull(row.thread_root_id, 'threadRootId'),
  };
}

export function mapProposal(row: Record<string, unknown>): Proposal {
  const snapshot = row.vote_snapshot;
  if (!Array.isArray(snapshot)) throw new DomainError('INVALID_STATE', 'Invalid poll snapshot');
  const advisory = row.advisory;
  if (advisory !== null && advisory !== undefined && typeof advisory !== 'object') {
    throw new DomainError('INVALID_STATE', 'Invalid poll advisory');
  }
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    authorUserId: asText(row.author_user_id, 'authorUserId'),
    title: asText(row.title, 'title'),
    body: asText(row.body, 'body'),
    status: asProposalStatus(asText(row.status, 'status')),
    approvedOptionKey: asTextOrNull(row.approved_option_key, 'approvedOptionKey'),
    revision: asEpoch(row.revision),
    pollMode: asPollMode(asText(row.poll_mode, 'pollMode')),
    pollPolicy: normalizePollPolicy((row.poll_policy ?? {}) as PollWeightPolicyInput),
    advisory: (advisory ?? null) as PollAdvisoryInput | null,
    voteOpenedAt: asEpochOrNull(row.vote_opened_at),
    voteSnapshot: snapshot as PollVoterSnapshot[],
    createdAt: asEpoch(row.created_at),
  };
}

export function mapProposalOption(row: Record<string, unknown>): ProposalOption {
  const risks = row.risks;
  if (!Array.isArray(risks) || risks.some((risk) => typeof risk !== 'string')) {
    throw new DomainError('INVALID_STATE', 'Invalid poll option risks');
  }
  return {
    id: asText(row.id, 'id'),
    proposalId: asText(row.proposal_id, 'proposalId'),
    key: asText(row.option_key, 'key'),
    label: asText(row.label, 'label'),
    explanation: asText(row.explanation, 'explanation'),
    estimatedTokenMin: row.estimated_token_min == null ? null : asEpoch(row.estimated_token_min),
    estimatedTokenMax: row.estimated_token_max == null ? null : asEpoch(row.estimated_token_max),
    estimateBasis: asTextOrNull(row.estimate_basis, 'estimateBasis'),
    estimateProvenance: asTextOrNull(row.estimate_provenance, 'estimateProvenance'),
    estimatedDeveloperMinutesMin:
      row.estimated_developer_minutes_min == null
        ? null
        : asEpoch(row.estimated_developer_minutes_min),
    estimatedDeveloperMinutesMax:
      row.estimated_developer_minutes_max == null
        ? null
        : asEpoch(row.estimated_developer_minutes_max),
    developerEstimateBasis: asTextOrNull(
      row.developer_estimate_basis,
      'developerEstimateBasis',
    ),
    developerEstimateProvenance: asTextOrNull(
      row.developer_estimate_provenance,
      'developerEstimateProvenance',
    ),
    risks: risks as string[],
    sortOrder: asEpoch(row.sort_order),
  };
}

export function mapTask(row: Record<string, unknown>): Task {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    title: asText(row.title, 'title'),
    status: asTaskStatus(asText(row.status, 'status')),
    revision: asEpoch(row.revision),
    revisionId: asText(row.revision_id, 'revisionId'),
    revisionHash: asText(row.revision_hash, 'revisionHash'),
    fields: mapTaskFields(row.fields),
    claim: (row.claim ?? null) as Task['claim'],
    modelRequirement: (row.model_requirement ?? null) as Task['modelRequirement'],
    planningSourceEvidence: (row.planning_source_evidence ?? null) as Exclude<Task['planningSourceEvidence'], undefined>,
    planningRequirements: (row.planning_requirements ?? null) as Exclude<Task['planningRequirements'], undefined>,
    supersession: (row.supersession ?? null) as Exclude<Task['supersession'], undefined>,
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

async function lockTask(tx: PoolClient, taskId: string): Promise<Task> {
  const result = await tx.query('SELECT * FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
  return mapTask(row);
}

async function taskSummary(tx: PoolClient, task: Task) {
  const names = await loadPublicProfiles(tx, task.claim ? [task.claim.userId] : []);
  const publications = await taskPublications.publicationSummaries(tx, task.projectId);
  return { ...toTaskSummary(task, task.claim ? names.get(task.claim.userId) : undefined), ...(publications.has(task.id) ? { publication: publications.get(task.id)! } : {}) };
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
  return row
    ? {
        ...mapMessage(row),
        mentions: (await loadMessageMentions(tx, [String(row.id)])).get(String(row.id)) ?? [],
      }
    : null;
}

async function checkChannelNonceScope(tx: PoolClient,channelId:string,nonce:string):Promise<void> {
  try { await tx.query('SELECT check_channel_nonce_scope($1,$2)',[channelId,nonce]); }
  catch(error) {
    const e=error as {code?:string;detail?:string};
    if(e.code==='23505'&&e.detail==='THREAD_NONCE_SCOPE') throw new DomainError('CONFLICT','Message nonce already used',{kind:'THREAD_NONCE_SCOPE'});
    throw error;
  }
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
    await checkChannelNonceScope(tx,channelId,nonce);
    const existing = await findMessageByNonce(tx, channelId, nonce);
    if (existing) {
      if (existing.threadRootId || existing.authorUserId !== userId) throw new DomainError('CONFLICT','Message nonce already used',{kind:'THREAD_NONCE_SCOPE'});
      return { message: existing, created: false };
    }
    const message: Message = {
      id: createId('msg'),
      projectId,
      channelId,
      authorUserId: userId,
      authorType: 'HUMAN',
      threadRootId: null,
      body,
      createdAt: now(),
      deletedAt: null,
      nonce,
    };
    const inserted = await tx.query(
      `INSERT INTO messages (
         id, project_id, channel_id, author_user_id, author_type, body, created_at, deleted_at, nonce
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (channel_id, nonce) DO NOTHING RETURNING id`,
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
    if (inserted.rowCount === 0) {
      // A concurrent winner commits before DO NOTHING completes. Read its saved
      // message in a fresh statement without aborting this transaction.
      await checkChannelNonceScope(tx,channelId,nonce);
      const raced = await findMessageByNonce(tx, channelId, nonce);
      if (raced) {
        if (raced.threadRootId || raced.authorUserId !== userId) throw new DomainError('CONFLICT','Message nonce already used',{kind:'THREAD_NONCE_SCOPE'});
        return { message: raced, created: false };
      }
      throw new DomainError('CONFLICT', 'Please try again');
    }
    message.mentions=(await loadMessageMentions(tx,[message.id])).get(message.id) ?? [];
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
  poll?: ProposalPollInput,
): Promise<Proposal> {
  const created = await withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'proposal.create');
    const normalized = normalizeProposalPoll(poll);
    const proposal: Proposal = {
      id: createId('prp'),
      projectId,
      authorUserId: userId,
      title,
      body,
      status: 'DISCUSSION',
      revision: 1,
      pollMode: 'SNAPSHOT_WEIGHTED',
      pollPolicy: normalized.policy,
      advisory: normalized.advisory,
      voteOpenedAt: null,
      voteSnapshot: [],
      approvedOptionKey: null,
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO proposals (
         id, project_id, author_user_id, title, body, status, revision,
         poll_mode, poll_policy, advisory, vote_opened_at, vote_snapshot, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12::jsonb, $13)`,
      [
        proposal.id,
        proposal.projectId,
        proposal.authorUserId,
        proposal.title,
        proposal.body,
        proposal.status,
        proposal.revision,
        proposal.pollMode,
        JSON.stringify(proposal.pollPolicy),
        proposal.advisory === null ? null : JSON.stringify(proposal.advisory),
        proposal.voteOpenedAt,
        JSON.stringify(proposal.voteSnapshot),
        proposal.createdAt,
      ],
    );
    for (const [sortOrder, option] of normalized.options.entries()) {
      await tx.query(
        `INSERT INTO proposal_options (
           id, proposal_id, option_key, label, explanation, estimated_token_min,
           estimated_token_max, estimate_basis, estimate_provenance,
           estimated_developer_minutes_min, estimated_developer_minutes_max,
           developer_estimate_basis, developer_estimate_provenance, risks, sort_order
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)`,
        [
          createId('opt'), proposal.id, option.key, option.label, option.explanation,
          option.estimatedTokens?.min ?? null, option.estimatedTokens?.max ?? null,
          option.estimatedTokens?.basis ?? null, option.estimatedTokens?.provenance ?? null,
          option.estimatedDeveloperMinutes?.min ?? null,
          option.estimatedDeveloperMinutes?.max ?? null,
          option.estimatedDeveloperMinutes?.basis ?? null,
          option.estimatedDeveloperMinutes?.provenance ?? null,
          JSON.stringify(option.risks), sortOrder,
        ],
      );
    }
    return { proposal, optionCount: normalized.options.length };
  });
  await capturePollAnalytics(ctx.adapters.analytics, {
    event: 'proposal created',
    distinctId: userId,
    properties: {
      project_id: created.proposal.projectId,
      proposal_id: created.proposal.id,
      poll_mode: created.proposal.pollMode,
      option_count: created.optionCount,
    },
  });
  return created.proposal;
}

export async function updateProposalAnalysis(
  ctx: PgContext,
  userId: string,
  proposalId: string,
  input: ProposalAnalysisUpdateInput,
): Promise<Proposal> {
  return withActor(ctx.pool, userId, async (tx) => {
    const proposal = mapProposal(await loadProposalRow(tx, proposalId));
    await requireCapPg(
      tx,
      userId,
      proposal.projectId,
      proposal.authorUserId === userId ? 'proposal.create' : 'proposal.decide',
    );

    await tx.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [proposalId]);
    const fresh = mapProposal(await loadProposalRow(tx, proposalId));
    await taskPublications.requireEditablePublicationProposal(tx, proposalId);
    if (fresh.status !== 'DISCUSSION' || fresh.voteOpenedAt !== null) {
      throw new DomainError('INVALID_STATE', 'Proposal analysis is frozen after voting opens');
    }
    if (input.expectedRevision !== fresh.revision) {
      throw new DomainError('CONFLICT', 'Proposal revision changed', {
        expectedRevision: input.expectedRevision,
        currentRevision: fresh.revision,
      });
    }

    const optionRows = await tx.query(
      `SELECT * FROM proposal_options
       WHERE proposal_id = $1
       ORDER BY sort_order, id
       FOR UPDATE`,
      [proposalId],
    );
    const storedOptions = (optionRows.rows as Record<string, unknown>[]).map(mapProposalOption);
    const normalized = normalizeProposalAnalysisUpdate(
      input,
      storedOptions.map((option) => option.key),
    );

    for (const [index, option] of storedOptions.entries()) {
      const update = normalized.options[index]!;
      await tx.query(
        `UPDATE proposal_options
         SET estimated_token_min = $3,
             estimated_token_max = $4,
             estimate_basis = $5,
             estimate_provenance = $6,
             estimated_developer_minutes_min = $7,
             estimated_developer_minutes_max = $8,
             developer_estimate_basis = $9,
             developer_estimate_provenance = $10,
             risks = $11::jsonb
         WHERE proposal_id = $1 AND id = $2`,
        [
          proposalId,
          option.id,
          update.estimatedTokens?.min ?? null,
          update.estimatedTokens?.max ?? null,
          update.estimatedTokens?.basis ?? null,
          update.estimatedTokens?.provenance ?? null,
          update.estimatedDeveloperMinutes?.min ?? null,
          update.estimatedDeveloperMinutes?.max ?? null,
          update.estimatedDeveloperMinutes?.basis ?? null,
          update.estimatedDeveloperMinutes?.provenance ?? null,
          JSON.stringify(update.risks),
        ],
      );
    }

    fresh.advisory = normalized.advisory;
    fresh.revision += 1;
    await tx.query(
      `UPDATE proposals
       SET advisory = $2::jsonb, revision = $3
       WHERE id = $1`,
      [
        proposalId,
        fresh.advisory === null ? null : JSON.stringify(fresh.advisory),
        fresh.revision,
      ],
    );
    return fresh;
  });
}

export async function openVote(ctx: PgContext, userId: string, proposalId: string): Promise<Proposal> {
  const opened = await withActor(ctx.pool, userId, async (tx) => {
    const proposal = mapProposal(await loadProposalRow(tx, proposalId));
    await requireCapPg(tx, userId, proposal.projectId, 'proposal.open_vote');
    await tx.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [proposalId]);
    const fresh = mapProposal(await loadProposalRow(tx, proposalId));
    await taskPublications.requirePublicationReadyForVote(tx, fresh);
    if (
      fresh.status === 'VOTING' &&
      (fresh.pollMode === 'LEGACY_EQUAL' || fresh.voteOpenedAt !== null)
    ) {
      return { proposal: fresh, transitioned: false };
    }
    if (fresh.status !== 'VOTING') fresh.status = transitionProposal(fresh.status, 'VOTING');
    if (fresh.pollMode === 'LEGACY_EQUAL') fresh.pollMode = 'SNAPSHOT_WEIGHTED';
    const project = await loadProjectById(tx, fresh.projectId);
    const memberRows = await tx.query('SELECT * FROM project_members WHERE project_id = $1', [project.id]);
    const members = (memberRows.rows as Record<string, unknown>[]).map(mapProjectMember);
    const voters = await Promise.all(members.map(async (member) => ({
      userId: member.userId,
      role: member.role,
      memberSince: member.createdAt,
      eligible: (await projectOrgCapabilitiesPg(tx, member.userId, project)).has('channel.write'),
    })));
    fresh.voteOpenedAt = Math.max(now(), ...members.map((member) => member.createdAt));
    fresh.voteSnapshot = snapshotPollVoters(voters, fresh.pollPolicy, fresh.voteOpenedAt);
    await tx.query(
      `UPDATE proposals
       SET status = $2, poll_mode = $3, vote_opened_at = $4, vote_snapshot = $5::jsonb
       WHERE id = $1`,
      [
        proposalId,
        fresh.status,
        fresh.pollMode,
        fresh.voteOpenedAt,
        JSON.stringify(fresh.voteSnapshot),
      ],
    );
    return { proposal: fresh, transitioned: true };
  });
  if (opened.transitioned) {
    await capturePollAnalytics(ctx.adapters.analytics, {
      event: 'poll opened',
      distinctId: userId,
      properties: {
        project_id: opened.proposal.projectId,
        proposal_id: opened.proposal.id,
        poll_mode: opened.proposal.pollMode,
      },
    });
  }
  return opened.proposal;
}

export async function vote(
  ctx: PgContext,
  userId: string,
  proposalId: string,
  option: string,
): Promise<void> {
  const proposal = await withActor(ctx.pool, userId, async (tx) => {
    const proposal = mapProposal(await loadProposalRow(tx, proposalId));
    await requireCapPg(tx, userId, proposal.projectId, 'channel.write');
    await tx.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [proposalId]);
    const fresh = mapProposal(await loadProposalRow(tx, proposalId));
    if (fresh.status !== 'VOTING') throw new DomainError('INVALID_STATE', 'Proposal is not voting');
    const selected = await tx.query(
      'SELECT 1 FROM proposal_options WHERE proposal_id = $1 AND option_key = $2',
      [proposalId, option],
    );
    if ((selected.rowCount ?? 0) === 0) {
      throw new DomainError('INVALID_INPUT', 'Unknown poll option', { option });
    }
    if (
      fresh.pollMode === 'SNAPSHOT_WEIGHTED' &&
      !fresh.voteSnapshot.some((snapshot) => snapshot.userId === userId)
    ) {
      throw new DomainError('FORBIDDEN', 'Viewer is not eligible in this poll snapshot');
    }
    await tx.query(
      `INSERT INTO votes (proposal_id, user_id, option) VALUES ($1, $2, $3)
       ON CONFLICT (proposal_id, user_id) DO UPDATE SET option = EXCLUDED.option`,
      [proposalId, userId, option],
    );
    return fresh;
  });
  await capturePollAnalytics(ctx.adapters.analytics, {
    event: 'poll vote cast',
    distinctId: userId,
    properties: {
      project_id: proposal.projectId,
      proposal_id: proposal.id,
      poll_mode: proposal.pollMode,
    },
  });
}

export async function decideProposal(
  ctx: PgContext,
  userId: string,
  proposalId: string,
  approved: boolean,
  approvedOptionKey?: string,
): Promise<Proposal> {
  const { proposal, changed } = await withActor(ctx.pool, userId, async (tx) => {
    const proposal = mapProposal(await loadProposalRow(tx, proposalId));
    await requireCapPg(tx, userId, proposal.projectId, 'proposal.decide');
    await tx.query('SELECT id FROM proposals WHERE id = $1 FOR UPDATE', [proposalId]);
    const fresh = mapProposal(await loadProposalRow(tx, proposalId));
    const options = await tx.query<{ key: string }>('SELECT option_key AS key FROM proposal_options WHERE proposal_id = $1', [proposalId]);
    const selected = approvedOptionForDecision(approved, approvedOptionKey, options.rows);
    await taskPublications.decideTaskPublication(tx, fresh, approved, approvedOptionKey);
    const linked = Boolean(await taskPublications.publicationForProposal(tx, proposalId));
    if (fresh.status === (approved ? 'DECIDED_APPROVED' : 'DECIDED_REJECTED') && linked) return { proposal: fresh, changed: false };
    const next = decidedStatus(fresh.status, approved, linked);
    if (next === 'CANCELLED' && fresh.status === 'CANCELLED') return { proposal: fresh, changed: false }; // a retried decline
    fresh.status = transitionProposal(fresh.status, next);
    fresh.approvedOptionKey = selected;
    await tx.query('UPDATE proposals SET status = $2, approved_option_key = $3 WHERE id = $1', [proposalId, fresh.status, selected]);
    return { proposal: fresh, changed: true };
  });
  if (changed) await capturePollAnalytics(ctx.adapters.analytics, {
    event: 'proposal decided',
    distinctId: userId,
    properties: {
      project_id: proposal.projectId,
      proposal_id: proposal.id,
      poll_mode: proposal.pollMode,
      decision_state: proposal.status,
    },
  });
  return proposal;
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
      claim: null,
      modelRequirement: null,
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO tasks (
         id, project_id, title, status, revision, revision_id, revision_hash, fields, created_at,
         claim, model_requirement
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, NULL, NULL)`,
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
  expectedRevision?: number,
): Promise<Task> {
  return withActor(ctx.pool, userId, async (tx) => {
    const initial = mapTask(await loadTaskRow(tx, taskId));
    await requireCapPg(tx, userId, initial.projectId, 'task.create');
    const task = await lockTask(tx, taskId);
    requireNotSuperseded(task);
    const published = await taskPublications.requireEditableTaskText(tx, task, fields);
    if (expectedRevision !== undefined && expectedRevision !== task.revision) {
      throw new DomainError('CONFLICT', 'The task changed. Reload its saved revision before editing.');
    }
    const nextHash = await hashTaskRevision(fields);
    // A published quest saved with unchanged (normalized) content keeps its revision: nothing to stamp or invalidate.
    if (published && !executionRelevantChanged(task.fields, fields)) return task;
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

export async function claimTask(
  ctx: PgContext,
  userId: string,
  taskId: string,
  note?: string | null,
): Promise<Task> {
  return withActor(ctx.pool, userId, async (tx) => {
    const initial = mapTask(await loadTaskRow(tx, taskId));
    const member = await findProjectMember(tx, initial.projectId, userId);
    if (!member || !capabilitiesForProjectRole(member.role).has('channel.write')) {
      throw new DomainError('FORBIDDEN', 'Project membership with channel.write is required');
    }
    const task = await lockTask(tx, taskId);
    await taskPublications.requireTaskPublicationVisible(tx, await loadProjectById(tx, task.projectId), task, userId);
    const publication = await tx.query<{ state: string }>('SELECT state FROM task_publication_entries WHERE task_id = $1', [task.id]);
    requireClaimablePublicationState(publication.rows[0]?.state);
    if (task.status === 'CLAIMED' && task.claim?.userId === userId) return task;
    const open = await tx.query<{ id: string }>(
      `SELECT dep.id FROM task_publication_entries e
       JOIN task_publications p ON p.id = e.publication_id
       CROSS JOIN LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') d(item)
       CROSS JOIN LATERAL jsonb_array_elements_text(d.item->'dependsOnTaskIds') dep(id)
       LEFT JOIN tasks pt ON pt.id = dep.id
       WHERE e.task_id = $1 AND d.item->>'taskId' = $1 AND pt.status IS DISTINCT FROM 'DONE' AND pt.status IS DISTINCT FROM 'CANCELLED'`,
      [task.id],
    );
    requireClosedPrerequisites(open.rows.map((row) => row.id));
    if (task.claim || (task.status !== 'BACKLOG' && task.status !== 'READY')) {
      throw new DomainError('INVALID_STATE', 'Task cannot be claimed in its current state');
    }
    try {
      const result = await tx.query('SELECT * FROM claim_task_guarded($1, $2, $3)', [taskId, normalizeTaskNote(note), now()]);
      const row = result.rows[0] as Record<string, unknown> | undefined;
      if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
      return mapTask(row);
    } catch (error) {
      throwTaskClaimError(error);
    }
  });
}

function throwTaskClaimError(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === '22023') throw new DomainError('INVALID_STATE', 'Task cannot change its claim in the current state');
  if (code === '22001') throw new DomainError('INVALID_INPUT', 'Task note must contain at most 280 characters');
  if (code === '42501') throw new DomainError('FORBIDDEN', 'Project capability is required');
  throw error;
}

export async function releaseTaskClaim(
  ctx: PgContext,
  userId: string,
  taskId: string,
): Promise<Task | TaskReleaseReceipt> {
  return withActor(ctx.pool, userId, async (tx) => {
    try {
      const result = await tx.query<{ released_task: Record<string, unknown> | null }>(
        'SELECT release_task_claim_guarded($1) AS released_task', [taskId],
      );
      const released = result.rows[0]?.released_task;
      if (!released) throw new DomainError('NOT_FOUND', 'Task not found');
      if (released.released === true) {
        return { id: asText(released.id, 'id'), status: asTaskStatus(asText(released.status, 'status')), claim: null, released: true };
      }
      return mapTask(released);
    } catch (error) {
      throwTaskClaimError(error);
    }
  });
}

/** The guarded release answers NULL when it changed nothing. */
async function releasedByGuard(tx: PoolClient, taskId: string): Promise<boolean> {
  const result = await tx.query<{ released_task: unknown }>('SELECT release_task_claim_guarded($1) AS released_task', [taskId]);
  return result.rows[0]?.released_task != null;
}

export async function releaseOwnTaskClaim(ctx: PgContext, userId: string, taskId: string): Promise<boolean> {
  return withActor(ctx.pool, userId, async (tx) => {
    const holds = (row: Record<string, unknown> | undefined) => {
      if (!row) return false;
      const task = mapTask(row);
      return task.status === 'CLAIMED' && task.claim?.userId === userId;
    };
    // A member can lock the row (tasks_update admits any member): the lock holds from this
    // check through the guarded release, so a claim made in between waits and is never released.
    const locked = await tx.query('SELECT * FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
    if (locked.rows[0]) {
      if (!holds(locked.rows[0])) return false;
      try {
        return await releasedByGuard(tx, taskId);
      } catch (error) {
        throwTaskClaimError(error);
      }
    }
    // A former member still holding a public quest's claim cannot lock the row. Holding no
    // maintainer role, the guarded release can only free their own claim: when the claim moved
    // to someone else it refuses (42501), and that is a no-op here.
    const read = await tx.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
    if (!read.rows[0]) throw new DomainError('NOT_FOUND', 'Task not found');
    if (!holds(read.rows[0])) return false;
    await tx.query('SAVEPOINT release_own');
    try {
      return await releasedByGuard(tx, taskId);
    } catch (error) {
      await tx.query('ROLLBACK TO SAVEPOINT release_own');
      const code = (error as { code?: string }).code;
      if (code === '42501') return false;
      // "Not claimed" (released meanwhile) is a no-op; an active run is still a refusal.
      if (code === '22023' && !holds((await tx.query('SELECT * FROM tasks WHERE id = $1', [taskId])).rows[0])) return false;
      throwTaskClaimError(error);
    }
  });
}

export async function setTaskModelRequirement(
  ctx: PgContext,
  userId: string,
  taskId: string,
  requirement: TaskModelRequirement | null,
  expectedRequirement?: TaskModelRequirement | null,
): Promise<Task> {
  return withActor(ctx.pool, userId, async (tx) => {
    const initial = mapTask(await loadTaskRow(tx, taskId));
    await requireCapPg(tx, userId, initial.projectId, 'task.create');
    const member = await findProjectMember(tx, initial.projectId, userId);
    if (!member || !capabilitiesForProjectRole(member.role).has('task.create')) {
      throw new DomainError('FORBIDDEN', 'Project task.create capability is required');
    }
    const normalized = normalizeTaskModelRequirement(requirement);
    const task = await lockTask(tx, taskId);
    requireNotSuperseded(task);
    await taskPublications.requireEditableTaskPublication(tx, taskId);
    requireCurrentTaskModelRequirement(task.modelRequirement, expectedRequirement);
    task.modelRequirement = normalized;
    await tx.query('UPDATE tasks SET model_requirement = $2::jsonb WHERE id = $1', [
      taskId, normalized === null ? null : JSON.stringify(normalized),
    ]);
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
  try {
    await withService(ctx.servicePool, actorId, (tx) =>
      tx.query('SELECT apply_capacity_pass_guarded($1, $2, $3, $4)', [
        createId('grt'),
        createId('aud'),
        projectId,
        actorId,
      ]),
    );
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === '42501') {
      throw new DomainError('FORBIDDEN', 'Missing capability', { required: 'billing.manage' });
    }
    throw error;
  }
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
    const task = mapTask(row);
    await taskPublications.requireTaskPublicationVisible(tx, project, task, userId);
    return { project, task };
  });
}

export async function getTaskWorkBrief(
  ctx: PgContext,
  projectSlug: string,
  taskId: string,
  viewerId: string | null,
): Promise<TaskWorkBrief> {
  const { project, task } = await getScopedTask(ctx, projectSlug, taskId, viewerId);
  const names = await withActor(ctx.pool, viewerId, (tx) =>
    loadPublicProfiles(tx, task.claim ? [task.claim.userId] : []),
  );
  const { publications, reviewedHash, gauntletSettings } = await withActor(ctx.pool, viewerId, async (tx) => ({
    publications: await taskPublications.publicationSummaries(tx, project.id),
    reviewedHash: await taskPublications.reviewedTaskHash(tx, task.id),
    gauntletSettings: await questGauntletSettingsFor(tx, task.id),
  }));
  const repository = await getProjectRepositoryConnection(ctx, projectSlug, viewerId);
  return createTaskWorkBrief(project, task, task.claim ? names.get(task.claim.userId) : undefined, publications.get(task.id), repository, reviewedHash, gauntletSettings);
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
    await taskPublications.requireProposalPublicationVisible(tx, project, proposalId, userId);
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
    const tasks = (result.rows as Record<string, unknown>[]).map(mapTask);
    const names = await loadPublicProfiles(tx, tasks.flatMap((task) => task.claim ? [task.claim.userId] : []));
    const publications = await taskPublications.publicationSummaries(tx, project.id);
    return {
      project,
      tasks: tasks.map((task) => ({ ...toTaskSummary(task, task.claim ? names.get(task.claim.userId) : undefined), ...(publications.has(task.id) ? { publication: publications.get(task.id)! } : {}) })),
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
    const messageRows = await tx.query('SELECT * FROM messages WHERE channel_id = $1 AND thread_root_id IS NULL AND deleted_at IS NULL ORDER BY created_at', [
      channel.id,
    ]);
    const messages = (messageRows.rows as Record<string, unknown>[]).map(mapMessage);
    const mentions = await loadMessageMentions(tx,messages.map(m=>m.id));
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
        mentions: mentions.get(message.id) ?? [],
        createdAt: message.createdAt,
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
    await taskPublications.requireTaskPublicationVisible(tx, project, task, viewerId);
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
      task: await taskSummary(tx, task),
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
    await taskPublications.requireProposalPublicationVisible(tx, project, proposalId, viewerId);
    const proposal = mapProposal(row);
    const optionRows = await tx.query(
      'SELECT * FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order',
      [proposal.id],
    );
    const options = (optionRows.rows as Record<string, unknown>[]).map(mapProposalOption).map((option) => ({
      id: option.id,
      key: option.key,
      label: option.label,
      explanation: option.explanation,
      estimatedTokens:
        option.estimatedTokenMin === null || option.estimatedTokenMax === null
          ? null
          : {
              min: option.estimatedTokenMin,
              max: option.estimatedTokenMax,
              basis: option.estimateBasis ?? '',
              provenance: option.estimateProvenance ?? '',
            },
      estimatedDeveloperMinutes:
        option.estimatedDeveloperMinutesMin === null ||
        option.estimatedDeveloperMinutesMax === null ||
        option.developerEstimateBasis === null ||
        option.developerEstimateProvenance === null
          ? null
          : {
              min: option.estimatedDeveloperMinutesMin,
              max: option.estimatedDeveloperMinutesMax,
              basis: option.developerEstimateBasis,
              provenance: option.developerEstimateProvenance,
            },
      risks: option.risks,
      sortOrder: option.sortOrder,
    }));
    const voteRows = await tx.query<{ proposal_id: string; user_id: string; option: string }>(
      'SELECT proposal_id, user_id, option FROM votes WHERE proposal_id = $1',
      [proposal.id],
    );
    const votes = voteRows.rows.map((vote) => ({
      proposalId: vote.proposal_id,
      userId: vote.user_id,
      option: vote.option,
    }));
    const weights = new Map(
      proposal.voteSnapshot.map((snapshot) => [snapshot.userId, snapshot.totalWeight]),
    );
    const ballotWeight = (userId: string) =>
      proposal.pollMode === 'LEGACY_EQUAL' ? 1 : (weights.get(userId) ?? 0);
    const weightedTallies = options.map((option) => {
      const ballots = votes.filter((vote) => vote.option === option.key);
      return {
        optionKey: option.key,
        ballots: ballots.length,
        weight: ballots.reduce((sum, vote) => sum + ballotWeight(vote.userId), 0),
      };
    });
    const highestWeight = Math.max(0, ...weightedTallies.map((tally) => tally.weight));
    const leadingOptionKeys = weightedTallies
      .filter((tally) => tally.weight === highestWeight && highestWeight > 0)
      .map((tally) => tally.optionKey);
    const weightedOutcome = {
      kind: (highestWeight === 0 ? 'NO_VOTES' : leadingOptionKeys.length === 1 ? 'WINNER' : 'TIE') as
        | 'NO_VOTES'
        | 'WINNER'
        | 'TIE',
      optionKeys: leadingOptionKeys,
      weight: highestWeight,
    };
    const viewerCapabilities = viewerId
      ? await projectOrgCapabilitiesPg(tx, viewerId, project)
      : null;
    const canMaintain = viewerCapabilities?.has('proposal.decide') ?? false;
    const publication = await tx.query<{ id: string }>(
      'SELECT id FROM task_publications WHERE proposal_id = $1', [proposal.id],
    );
    return {
      publicationId: publication.rows[0]?.id ?? null,
      project,
      proposal: toProposalSummary(proposal),
      options,
      votes,
      yes: votes.filter((vote) => vote.option === 'yes').length,
      no: votes.filter((vote) => vote.option === 'no').length,
      weightedTallies,
      weightedOutcome,
      totalVotes: votes.length,
      totalWeight: weightedTallies.reduce((sum, tally) => sum + tally.weight, 0),
      currentViewerWeight:
        viewerId === null
          ? null
          : proposal.pollMode === 'LEGACY_EQUAL'
            ? viewerCapabilities?.has('channel.write')
              ? 1
              : null
            : (proposal.voteSnapshot.find((item) => item.userId === viewerId)?.totalWeight ?? null),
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
      task: taskRow ? await taskSummary(tx, mapTask(taskRow)) : null,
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
