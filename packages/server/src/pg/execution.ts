import {
  assertBuildSlotQuota,
  assertConcurrentRunQuota,
  assertManifestMatch,
  assertPersonalRunnerQuota,
  assertProjectRunnerAllowed,
  claimLease as applyLeaseClaim,
  digestManifest,
  DomainError,
  hashLeaseToken,
  invalidatePledgeOnRevisionChange,
  issueLeaseToken,
  slotConsumesQuota,
  transitionBuildSlot,
  transitionPledge,
  transitionRun,
  transitionTask,
  type BuildSlotStatus,
  type ExecutionManifest,
  type PledgeStatus,
  type RunStatus,
  type TaskRevisionFields,
  type TaskStatus,
} from '@multiplayer/domain';
import type { DraftPullRequest } from '@multiplayer/github';
import { createId, now } from '../ids.js';
import { requireTaskTakesPledges } from '../task-supersession.js';
import type {
  AgentPledge,
  ExecutionRun,
  Project,
  PullRequestCache,
  Runner,
  RunEvent,
  StoredLease,
  StoredManifest,
  Task,
} from '../models.js';
import type {
  ProjectPullListView,
  RunExecutionView,
  RunnerSummary,
  ScopedPullView,
  ScopedRunView,
} from '../query-types.js';
import { toPullSummary, toRunSummary, toRunnerSummary, toTaskSummary } from '../query-types.js';
import {
  asEpoch,
  asEpochOrNull,
  assertChildVisibleByGuc,
  isUniqueViolation,
  loadProjectById,
  loadPublicProfiles,
  loadUser,
  loadVisibleProjectBySlug,
  notifyPledgeOfferPg,
  projectEntitlementsPg,
  projectOrgCapabilitiesPg,
  requireCapPg,
  setActor,
  userEntitlementsPg,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor } from './client.js';

const IN_FLIGHT_RUN_STATUSES: readonly RunStatus[] = [
  'STARTING',
  'RUNNING',
  'PAUSED',
  'BLOCKED_PROVIDER_LIMIT',
  'BLOCKED_POLICY',
  'BLOCKED_INPUT',
];

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asTextOrNull(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asText(value, field);
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asJson<T>(value: unknown, field: string): T {
  if (value && typeof value === 'object') return value as T;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asRunnerOwnership(value: string): Runner['ownership'] {
  if (value === 'PERSONAL' || value === 'PROJECT') return value;
  throw new DomainError('INVALID_STATE', 'Invalid runner ownership');
}

function asRunnerStatus(value: string): Runner['status'] {
  if (
    value === 'PAIRING' ||
    value === 'ONLINE' ||
    value === 'BUSY' ||
    value === 'DEGRADED' ||
    value === 'OFFLINE' ||
    value === 'REVOKED' ||
    value === 'UPDATE_REQUIRED'
  ) {
    return value;
  }
  throw new DomainError('INVALID_STATE', 'Invalid runner status');
}

function asPledgeStatus(value: string): PledgeStatus {
  const allowed: readonly PledgeStatus[] = [
    'DRAFT',
    'OFFERED',
    'ACCEPTED',
    'REJECTED',
    'REVOKED',
    'EXPIRED',
    'INVALIDATED',
    'LEASED',
    'RUNNING',
    'COMPLETED',
    'FAILED',
    'BLOCKED',
  ];
  if ((allowed as readonly string[]).includes(value)) return value as PledgeStatus;
  throw new DomainError('INVALID_STATE', 'Invalid pledge status');
}

function asRunStatus(value: string): RunStatus {
  const allowed: readonly RunStatus[] = [
    'QUEUED',
    'LEASED',
    'STARTING',
    'RUNNING',
    'PAUSED',
    'BLOCKED_PROVIDER_LIMIT',
    'BLOCKED_POLICY',
    'BLOCKED_INPUT',
    'COMPLETED',
    'FAILED',
    'CANCELLED',
    'TIMED_OUT',
    'LOST',
  ];
  if ((allowed as readonly string[]).includes(value)) return value as RunStatus;
  throw new DomainError('INVALID_STATE', 'Invalid run status');
}

function asTaskStatus(value: string): TaskStatus {
  const allowed: readonly TaskStatus[] = [
    'BACKLOG',
    'READY',
    'CLAIMED',
    'IN_PROGRESS',
    'BLOCKED',
    'IN_REVIEW',
    'DONE',
    'CANCELLED',
  ];
  if ((allowed as readonly string[]).includes(value)) return value as TaskStatus;
  throw new DomainError('INVALID_STATE', 'Invalid task status');
}

function asNetworkPolicy(value: string): TaskRevisionFields['networkPolicy'] {
  if (value === 'none' || value === 'restricted' || value === 'full') return value;
  throw new DomainError('INVALID_STATE', 'Invalid network policy');
}

function asAdapter(value: string): AgentPledge['adapter'] {
  if (value === 'codex' || value === 'simulated') return value;
  throw new DomainError('INVALID_STATE', 'Invalid adapter');
}

function isInFlightRun(status: RunStatus): boolean {
  return (IN_FLIGHT_RUN_STATUSES as readonly string[]).includes(status);
}

function mapRunner(row: Record<string, unknown>): Runner {
  return {
    id: asText(row.id, 'id'),
    ownership: asRunnerOwnership(asText(row.ownership, 'ownership')),
    ownerUserId: asTextOrNull(row.owner_user_id, 'ownerUserId'),
    projectId: asTextOrNull(row.project_id, 'projectId'),
    name: asText(row.name, 'name'),
    status: asRunnerStatus(asText(row.status, 'status')),
    publicKey: asText(row.public_key, 'publicKey'),
    pairingCodeHash: asTextOrNull(row.pairing_code_hash, 'pairingCodeHash'),
    createdAt: asEpoch(row.created_at),
  };
}

function mapPledge(row: Record<string, unknown>): AgentPledge {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    taskId: asText(row.task_id, 'taskId'),
    taskRevisionHash: asText(row.task_revision_hash, 'taskRevisionHash'),
    runnerId: asText(row.runner_id, 'runnerId'),
    contributorId: asText(row.contributor_id, 'contributorId'),
    adapter: asAdapter(asText(row.adapter, 'adapter')),
    capabilityLabel: asText(row.capability_label, 'capabilityLabel'),
    maxDurationMs: asEpoch(row.max_duration_ms),
    maxAttempts: asEpoch(row.max_attempts),
    autoStart: asBoolean(row.auto_start),
    workspaceWrite: asBoolean(row.workspace_write),
    networkPolicy: asNetworkPolicy(asText(row.network_policy, 'networkPolicy')),
    status: asPledgeStatus(asText(row.status, 'status')),
    signature: asText(row.signature, 'signature'),
    expiresAt: asEpoch(row.expires_at),
    createdAt: asEpoch(row.created_at),
  };
}

function mapRun(row: Record<string, unknown>): ExecutionRun {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    taskId: asText(row.task_id, 'taskId'),
    pledgeId: asText(row.pledge_id, 'pledgeId'),
    runnerId: asText(row.runner_id, 'runnerId'),
    status: asRunStatus(asText(row.status, 'status')),
    branch: asTextOrNull(row.branch, 'branch'),
    pullRequestId: asTextOrNull(row.pull_request_id, 'pullRequestId'),
    checkpoint: asTextOrNull(row.checkpoint, 'checkpoint'),
    createdAt: asEpoch(row.created_at),
  };
}

function mapLease(row: Record<string, unknown>): StoredLease {
  return {
    id: asText(row.id, 'id'),
    pledgeId: asText(row.pledge_id, 'pledgeId'),
    runId: asText(row.run_id, 'runId'),
    runnerId: asText(row.runner_id, 'runnerId'),
    manifestId: asText(row.manifest_id, 'manifestId'),
    manifestDigest: asText(row.manifest_digest, 'manifestDigest'),
    tokenHash: asText(row.token_hash, 'tokenHash'),
    expiresAt: asEpoch(row.expires_at),
    claimedAt: asEpochOrNull(row.claimed_at),
    revokedAt: asEpochOrNull(row.revoked_at),
  };
}

function mapPull(row: Record<string, unknown>): PullRequestCache {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    number: asEpoch(row.number),
    title: asText(row.title, 'title'),
    draft: asBoolean(row.draft),
    state: asText(row.state, 'state'),
    htmlUrl: asText(row.html_url, 'htmlUrl'),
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
    fields: asJson<TaskRevisionFields>(row.fields, 'fields'),
    claim: (row.claim ?? null) as Task['claim'],
    modelRequirement: (row.model_requirement ?? null) as Task['modelRequirement'],
    createdAt: asEpoch(row.created_at),
  };
}

async function lookupRunnerById(tx: PoolClient, runnerId: string): Promise<Runner | null> {
  const result = await tx.query('SELECT * FROM lookup_runner_for_actor($1)', [runnerId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.name == null) return null;
  return mapRunner(row);
}

async function lookupLeaseByTokenHash(
  tx: PoolClient,
  tokenHash: string,
  runnerId: string,
): Promise<StoredLease | null> {
  const result = await tx.query('SELECT * FROM lookup_lease_by_token_hash($1, $2)', [
    tokenHash,
    runnerId,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapLease(row) : null;
}

async function lookupRunById(tx: PoolClient, runId: string): Promise<ExecutionRun | null> {
  const result = await tx.query('SELECT * FROM lookup_run_by_id($1)', [runId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.status == null) {
    await assertChildVisibleByGuc(tx, asText(row.project_id, 'projectId'));
    return null;
  }
  return mapRun(row);
}

async function lookupPledgeById(tx: PoolClient, pledgeId: string): Promise<AgentPledge | null> {
  const result = await tx.query('SELECT * FROM lookup_pledge_by_id($1)', [pledgeId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.status == null) {
    await assertChildVisibleByGuc(tx, asText(row.project_id, 'projectId'));
    return null;
  }
  return mapPledge(row);
}

/** Locks the task row (closeQuest and supersede lock it FOR UPDATE) and refuses a closed, superseded or finished task. */
async function lockTaskTakingPledges(tx: PoolClient, taskId: string): Promise<void> {
  const locked = await tx.query('SELECT status, supersession FROM tasks WHERE id = $1 FOR SHARE', [taskId]);
  const row = locked.rows[0] as { status: Task['status']; supersession: Task['supersession'] } | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
  requireTaskTakesPledges({ status: row.status, supersession: row.supersession ?? null });
}

async function lookupTaskById(tx: PoolClient, taskId: string): Promise<Task | null> {
  const result = await tx.query('SELECT * FROM lookup_task_by_id($1)', [taskId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.title == null) {
    await assertChildVisibleByGuc(tx, asText(row.project_id, 'projectId'));
    return null;
  }
  return mapTask(row);
}

async function requireRun(tx: PoolClient, runId: string): Promise<ExecutionRun> {
  const run = await lookupRunById(tx, runId);
  if (!run) throw new DomainError('NOT_FOUND', 'Run not found');
  return run;
}

async function requireLeaseToken(leaseToken: string | undefined): Promise<string> {
  if (!leaseToken) throw new DomainError('FORBIDDEN', 'Lease token required');
  return hashLeaseToken(leaseToken);
}

async function lookupRunForLeaseToken(
  tx: PoolClient,
  tokenHash: string,
  runnerId: string,
): Promise<ExecutionRun | null> {
  const result = await tx.query('SELECT * FROM lookup_run_for_lease_token($1, $2)', [
    tokenHash,
    runnerId,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapRun(row) : null;
}

async function lookupRunnerForLeaseToken(
  tx: PoolClient,
  tokenHash: string,
  runnerId: string,
): Promise<Runner | null> {
  const result = await tx.query('SELECT * FROM lookup_runner_for_lease_token($1, $2)', [
    tokenHash,
    runnerId,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapRunner(row) : null;
}

/** claimLease only: the caller presented a lease token. Other runner methods use DEFINER writers. */
async function setProjectOwnerActor(tx: PoolClient, projectId: string): Promise<void> {
  const project = await loadProjectById(tx, projectId);
  await setActor(tx, project.ownerUserId);
}

async function runnerSetRunStatus(
  tx: PoolClient,
  runId: string,
  status: RunStatus,
  tokenHash: string,
): Promise<void> {
  await tx.query('SELECT runner_set_run_status($1, $2, $3)', [runId, status, tokenHash]);
}

async function runnerSetRunCheckpoint(
  tx: PoolClient,
  runId: string,
  checkpoint: string,
  tokenHash: string,
): Promise<void> {
  await tx.query('SELECT runner_set_run_checkpoint($1, $2, $3)', [runId, checkpoint, tokenHash]);
}

async function runnerSetRunBranch(
  tx: PoolClient,
  runId: string,
  branch: string,
  tokenHash: string,
): Promise<void> {
  await tx.query('SELECT runner_set_run_branch($1, $2, $3)', [runId, branch, tokenHash]);
}

async function runnerCompleteRun(
  tx: PoolClient,
  runId: string,
  pullRequestId: string,
  status: RunStatus,
  tokenHash: string,
): Promise<void> {
  await tx.query('SELECT runner_complete_run($1, $2, $3, $4)', [
    runId,
    pullRequestId,
    status,
    tokenHash,
  ]);
}

async function runnerSetPledgeStatus(
  tx: PoolClient,
  pledgeId: string,
  status: PledgeStatus,
  tokenHash: string,
): Promise<void> {
  await tx.query('SELECT runner_set_pledge_status($1, $2, $3)', [pledgeId, status, tokenHash]);
}

async function runnerSetTaskStatus(
  tx: PoolClient,
  taskId: string,
  status: TaskStatus,
  tokenHash: string,
): Promise<void> {
  await tx.query('SELECT runner_set_task_status($1, $2, $3)', [taskId, status, tokenHash]);
}

async function lockProject(tx: PoolClient, projectId: string): Promise<void> {
  const result = await tx.query<{ lock_project_guarded: boolean }>(
    'SELECT lock_project_guarded($1)',
    [projectId],
  );
  if (result.rows[0]?.lock_project_guarded !== true) {
    throw new DomainError('NOT_FOUND', 'Project not found');
  }
}

async function countInFlightRuns(tx: PoolClient, projectId: string): Promise<number> {
  const result = await tx.query<{ n: number | string }>(
    `SELECT count(*)::int AS n
     FROM runs
     WHERE project_id = $1 AND status = ANY($2::text[])`,
    [projectId, IN_FLIGHT_RUN_STATUSES],
  );
  return asEpoch(result.rows[0]?.n ?? 0);
}

async function countPersonalRunners(tx: PoolClient, userId: string): Promise<number> {
  const result = await tx.query<{ n: number | string }>(
    `SELECT count(*)::int AS n
     FROM runners
     WHERE ownership = 'PERSONAL'
       AND owner_user_id = $1
       AND status <> 'REVOKED'`,
    [userId],
  );
  return asEpoch(result.rows[0]?.n ?? 0);
}

async function countConsumingSlots(tx: PoolClient, projectId: string): Promise<number> {
  const result = await tx.query<{ status: string }>(
    'SELECT status FROM build_slots WHERE project_id = $1',
    [projectId],
  );
  return result.rows.filter((row) => slotConsumesQuota(row.status as BuildSlotStatus)).length;
}

async function taskHasConsumingSlot(tx: PoolClient, taskId: string): Promise<boolean> {
  const result = await tx.query<{ status: string }>(
    'SELECT status FROM build_slots WHERE task_id = $1',
    [taskId],
  );
  return result.rows.some((row) => slotConsumesQuota(row.status as BuildSlotStatus));
}

async function updateRunStatus(tx: PoolClient, runId: string, status: RunStatus): Promise<void> {
  await tx.query('UPDATE runs SET status = $2 WHERE id = $1', [runId, status]);
}

async function updatePledgeStatus(
  tx: PoolClient,
  pledgeId: string,
  status: PledgeStatus,
): Promise<void> {
  await tx.query('UPDATE pledges SET status = $2 WHERE id = $1', [pledgeId, status]);
}

async function loadLeaseForUpdate(tx: PoolClient, leaseId: string): Promise<StoredLease | null> {
  const result = await tx.query('SELECT * FROM leases WHERE id = $1 FOR UPDATE', [leaseId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapLease(row) : null;
}

async function claimLeaseRow(
  tx: PoolClient,
  leaseId: string,
  claimedAt: number,
): Promise<StoredLease | null> {
  const result = await tx.query(
    `UPDATE leases
     SET claimed_at = $2
     WHERE id = $1 AND claimed_at IS NULL
     RETURNING *`,
    [leaseId, claimedAt],
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapLease(row) : null;
}

async function appendRunEventTx(
  tx: PoolClient,
  ctx: PgContext,
  runId: string,
  type: string,
  body: string,
  mode: 'member' | 'runner' = 'member',
  tokenHash?: string,
): Promise<RunEvent> {
  const event: RunEvent = {
    id: createId('evt'),
    runId,
    seq: 0,
    type,
    body,
    createdAt: now(),
  };
  if (mode === 'runner') {
    if (!tokenHash) throw new DomainError('FORBIDDEN', 'Lease token required');
    const seqResult = await tx.query<{ runner_append_run_event: number | string }>(
      'SELECT runner_append_run_event($1, $2, $3, $4, $5, $6)',
      [event.id, runId, type, body, event.createdAt, tokenHash],
    );
    event.seq = asEpoch(seqResult.rows[0]?.runner_append_run_event ?? 1);
    void ctx.adapters.realtime.publish(`run:${runId}`, type, event);
    return event;
  }
  const locked = await tx.query('SELECT id FROM runs WHERE id = $1 FOR UPDATE', [runId]);
  if ((locked.rowCount ?? 0) === 0) throw new DomainError('NOT_FOUND', 'Run not found');
  const seqResult = await tx.query<{ next_seq: number | string }>(
    'SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM run_events WHERE run_id = $1',
    [runId],
  );
  event.seq = asEpoch(seqResult.rows[0]?.next_seq ?? 1);
  try {
    await tx.query(
      `INSERT INTO run_events (id, run_id, seq, type, body, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [event.id, event.runId, event.seq, event.type, event.body, event.createdAt],
    );
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new DomainError('CONFLICT', 'Run event sequence conflict');
  }
  void ctx.adapters.realtime.publish(`run:${runId}`, type, event);
  return event;
}

async function activateBuildSlotTx(
  tx: PoolClient,
  userId: string,
  projectId: string,
  title: string,
  taskId: string | null,
): Promise<void> {
  await requireCapPg(tx, userId, projectId, 'task.assign');
  const consuming = await countConsumingSlots(tx, projectId);
  assertBuildSlotQuota({
    activeQuotaConsumingSlots: consuming,
    effective: await projectEntitlementsPg(tx, projectId),
  });
  const createdAt = now();
  await tx.query(
    `INSERT INTO build_slots (id, project_id, title, status, task_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [createId('slt'), projectId, title, transitionBuildSlot('QUEUED', 'ACTIVE'), taskId, createdAt],
  );
}

export async function pairRunner(
  ctx: PgContext,
  userId: string,
  input: { name: string; ownership: 'PERSONAL' | 'PROJECT'; projectId?: string; publicKey: string },
): Promise<Runner> {
  return withActor(ctx.pool, userId, async (tx) => {
    await loadUser(tx, userId, { forUpdate: true });
    if (input.ownership === 'PROJECT') {
      if (!input.projectId) throw new DomainError('INVALID_INPUT', 'Project runner needs a project');
      await requireCapPg(tx, userId, input.projectId, 'runner.register_project');
      assertProjectRunnerAllowed(await projectEntitlementsPg(tx, input.projectId));
    } else {
      const registeredPersonalRunners = await countPersonalRunners(tx, userId);
      assertPersonalRunnerQuota({
        registeredPersonalRunners,
        effective: await userEntitlementsPg(tx, userId),
      });
    }
    const runner: Runner = {
      id: createId('runr'),
      ownership: input.ownership,
      ownerUserId: input.ownership === 'PERSONAL' ? userId : null,
      projectId: input.projectId ?? null,
      name: input.name,
      status: 'ONLINE',
      publicKey: input.publicKey,
      pairingCodeHash: null,
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO runners (
         id, ownership, owner_user_id, project_id, name, status, public_key, pairing_code_hash, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        runner.id,
        runner.ownership,
        runner.ownerUserId,
        runner.projectId,
        runner.name,
        runner.status,
        runner.publicKey,
        runner.pairingCodeHash,
        runner.createdAt,
      ],
    );
    return runner;
  });
}

export async function revokeRunner(
  ctx: PgContext,
  actorId: string,
  runnerId: string,
): Promise<Runner> {
  return withActor(ctx.pool, actorId, async (tx) => {
    const runner = await lookupRunnerById(tx, runnerId);
    if (!runner) throw new DomainError('NOT_FOUND', 'Runner not found');
    if (runner.ownerUserId !== actorId && runner.projectId) {
      await requireCapPg(tx, actorId, runner.projectId, 'runner.register_project');
    }
    await tx.query('UPDATE runners SET status = $2 WHERE id = $1', [runnerId, 'REVOKED']);
    return { ...runner, status: 'REVOKED' };
  });
}

export async function offerPledge(
  ctx: PgContext,
  userId: string,
  input: {
    taskId: string;
    runnerId: string;
    adapter: 'codex' | 'simulated';
    capabilityLabel: string;
    maxDurationMs: number;
    maxAttempts: number;
    autoStart: boolean;
    workspaceWrite: boolean;
    networkPolicy: TaskRevisionFields['networkPolicy'];
    signature: string;
  },
): Promise<AgentPledge> {
  return withActor(ctx.pool, userId, async (tx) => {
    const task = await lookupTaskById(tx, input.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    const project = await loadProjectById(tx, task.projectId);
    await requireCapPg(tx, userId, project.id, 'run.start');
    await lockTaskTakingPledges(tx, task.id);
    const runner = await lookupRunnerById(tx, input.runnerId);
    if (!runner) throw new DomainError('NOT_FOUND', 'Runner not found');
    if (runner.status === 'REVOKED') throw new DomainError('FORBIDDEN', 'Runner revoked');
    const createdAt = now();
    const pledge: AgentPledge = {
      id: createId('plg'),
      projectId: project.id,
      taskId: task.id,
      taskRevisionHash: task.revisionHash,
      runnerId: runner.id,
      contributorId: userId,
      adapter: input.adapter,
      capabilityLabel: input.capabilityLabel,
      maxDurationMs: input.maxDurationMs,
      maxAttempts: input.maxAttempts,
      autoStart: input.autoStart,
      workspaceWrite: input.workspaceWrite,
      networkPolicy: input.networkPolicy,
      status: 'OFFERED',
      signature: input.signature,
      expiresAt: createdAt + 7 * 24 * 3600_000,
      createdAt,
    };
    await tx.query(
      `INSERT INTO pledges (
         id, project_id, task_id, task_revision_hash, runner_id, contributor_id, adapter,
         capability_label, max_duration_ms, max_attempts, auto_start, workspace_write,
         network_policy, status, signature, expires_at, created_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
       )`,
      [
        pledge.id,
        pledge.projectId,
        pledge.taskId,
        pledge.taskRevisionHash,
        pledge.runnerId,
        pledge.contributorId,
        pledge.adapter,
        pledge.capabilityLabel,
        pledge.maxDurationMs,
        pledge.maxAttempts,
        pledge.autoStart,
        pledge.workspaceWrite,
        pledge.networkPolicy,
        pledge.status,
        pledge.signature,
        pledge.expiresAt,
        pledge.createdAt,
      ],
    );
    await notifyPledgeOfferPg(tx, pledge.id);
    return pledge;
  });
}

export async function acceptPledge(
  ctx: PgContext,
  actorId: string,
  pledgeId: string,
): Promise<{
  pledge: AgentPledge;
  run: ExecutionRun;
  lease: StoredLease;
  token: string;
  manifest: StoredManifest;
}> {
  const outcome = await withActor(ctx.pool, actorId, async (tx) => {
    const found = await lookupPledgeById(tx, pledgeId);
    if (!found) throw new DomainError('NOT_FOUND', 'Pledge not found');
    const project = await loadProjectById(tx, found.projectId);
    await requireCapPg(tx, actorId, project.id, 'task.accept_pledge');
    const locked = await tx.query('SELECT * FROM pledges WHERE id = $1 FOR UPDATE', [pledgeId]);
    const lockedRow = locked.rows[0] as Record<string, unknown> | undefined;
    if (!lockedRow) throw new DomainError('NOT_FOUND', 'Pledge not found');
    const pledge = mapPledge(lockedRow);
    if (pledge.status !== 'OFFERED') {
      throw new DomainError('INVALID_STATE', 'Pledge is not offered');
    }
    const task = await lookupTaskById(tx, pledge.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    // No task lock here: a close or supersede refuses a task with any pledge, so an offered pledge's task is never
    // closed afterwards. The check only keeps an older pledge from starting work on a closed task.
    requireTaskTakesPledges(task);
    if (pledge.taskRevisionHash !== task.revisionHash) {
      const next = invalidatePledgeOnRevisionChange(
        pledge.status,
        pledge.taskRevisionHash,
        task.revisionHash,
      );
      await updatePledgeStatus(tx, pledge.id, next);
      return { kind: 'invalidated' as const };
    }
    const accepted = transitionPledge(pledge.status, 'ACCEPTED');
    await updatePledgeStatus(tx, pledge.id, accepted);
    const consumingResult = await tx.query<{ lock_project_build_slot_quota: number | string | null }>(
      'SELECT lock_project_build_slot_quota($1)',
      [project.id],
    );
    const consuming = consumingResult.rows[0]?.lock_project_build_slot_quota;
    if (consuming === null || consuming === undefined) {
      throw new DomainError('NOT_FOUND', 'Project not found');
    }
    assertBuildSlotQuota({
      activeQuotaConsumingSlots: asEpoch(consuming),
      effective: await projectEntitlementsPg(tx, project.id),
    });
    if (!(await taskHasConsumingSlot(tx, task.id))) {
      await activateBuildSlotTx(tx, actorId, project.id, task.title, task.id);
    }
    const createdAt = now();
    const manifest: ExecutionManifest = {
      version: 1,
      taskId: task.id,
      taskRevisionId: task.revisionId,
      taskRevisionHash: task.revisionHash,
      projectId: project.id,
      repositoryIdentity: task.fields.repositoryId,
      baseSha: task.fields.baseSha,
      allowedPaths: task.fields.allowedPaths,
      prohibitedPaths: task.fields.prohibitedPaths,
      requiredTests: task.fields.requiredCommands,
      permittedCommandPolicy: ['pnpm', 'cargo', 'git'],
      networkPolicy: pledge.networkPolicy,
      secretRefs: [],
      maxWallClockMs: pledge.maxDurationMs,
      maxAttempts: pledge.maxAttempts,
      checkpointIntervalMs: 600_000,
      expectedArtifacts: ['draft_pr'],
      authorizingUserId: actorId,
      acceptedPledgeId: pledge.id,
      createdAt,
    };
    const digest = await digestManifest(manifest);
    const manifestRow: StoredManifest = { id: createId('man'), digest, manifest };
    await tx.query('INSERT INTO manifests (id, digest, manifest) VALUES ($1, $2, $3::jsonb)', [
      manifestRow.id,
      manifestRow.digest,
      JSON.stringify(manifest),
    ]);
    const run: ExecutionRun = {
      id: createId('run'),
      projectId: project.id,
      taskId: task.id,
      pledgeId: pledge.id,
      runnerId: pledge.runnerId,
      status: 'QUEUED',
      branch: null,
      pullRequestId: null,
      checkpoint: null,
      createdAt,
    };
    const leasedStatus = transitionRun(run.status, 'LEASED');
    run.status = leasedStatus;
    try {
      await tx.query(
        `INSERT INTO runs (
           id, project_id, task_id, pledge_id, runner_id, status, branch, pull_request_id, checkpoint, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          run.id,
          run.projectId,
          run.taskId,
          run.pledgeId,
          run.runnerId,
          run.status,
          run.branch,
          run.pullRequestId,
          run.checkpoint,
          run.createdAt,
        ],
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw new DomainError('CONFLICT', 'Pledge already accepted');
    }
    const issued = await issueLeaseToken();
    const lease: StoredLease = {
      id: createId('lse'),
      pledgeId: pledge.id,
      runId: run.id,
      runnerId: pledge.runnerId,
      manifestId: manifestRow.id,
      manifestDigest: digest,
      tokenHash: issued.tokenHash,
      expiresAt: createdAt + 15 * 60_000,
      claimedAt: null,
      revokedAt: null,
    };
    await tx.query(
      `INSERT INTO leases (
         id, pledge_id, run_id, runner_id, manifest_id, manifest_digest, token_hash,
         expires_at, claimed_at, revoked_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        lease.id,
        lease.pledgeId,
        lease.runId,
        lease.runnerId,
        lease.manifestId,
        lease.manifestDigest,
        lease.tokenHash,
        lease.expiresAt,
        lease.claimedAt,
        lease.revokedAt,
      ],
    );
    const leasedPledge = transitionPledge(accepted, 'LEASED');
    await updatePledgeStatus(tx, pledge.id, leasedPledge);
    return {
      kind: 'ok' as const,
      value: { pledge: { ...pledge, status: leasedPledge }, run, lease, token: issued.token, manifest: manifestRow },
    };
  });
  if (outcome.kind === 'invalidated') {
    throw new DomainError('INVALID_STATE', 'Pledge is bound to a different task revision', {
      reason: 'task_changed',
    });
  }
  return outcome.value;
}

export async function claimLease(
  ctx: PgContext,
  runnerId: string,
  token: string,
  presentedDigest: string,
): Promise<{ lease: StoredLease; run: ExecutionRun | undefined }> {
  return withActor(ctx.pool, null, async (tx) => {
    const tokenHash = await hashLeaseToken(token);
    const found = await lookupLeaseByTokenHash(tx, tokenHash, runnerId);
    if (!found) throw new DomainError('NOT_FOUND', 'Lease not found');
    const runner = await lookupRunnerForLeaseToken(tx, tokenHash, runnerId);
    if (!runner || runner.status === 'REVOKED') {
      throw new DomainError('FORBIDDEN', 'Revoked runner cannot claim work');
    }
    assertManifestMatch(found.manifestDigest, presentedDigest);
    const run = (await lookupRunForLeaseToken(tx, tokenHash, runnerId)) ?? undefined;
    const ownerId = await tx.query<{ lookup_project_owner_for_lease_token: string | null }>(
      'SELECT lookup_project_owner_for_lease_token($1, $2)',
      [tokenHash, runnerId],
    );
    const owner = ownerId.rows[0]?.lookup_project_owner_for_lease_token;
    if (owner) await setActor(tx, owner);
    else if (run) await setProjectOwnerActor(tx, run.projectId);

    if (run) await lockProject(tx, run.projectId);
    const still = await lookupRunnerForLeaseToken(tx, tokenHash, runnerId);
    if (!still || still.status === 'REVOKED') {
      throw new DomainError('FORBIDDEN', 'Revoked runner cannot claim work');
    }
    const lease = (await loadLeaseForUpdate(tx, found.id)) ?? found;
    const claimedAt = now();
    await applyLeaseClaim(lease, token, claimedAt);

    let reserved = false;
    let previousStatus: RunStatus | undefined;
    if (run && !isInFlightRun(run.status)) {
      const activeRuns = await countInFlightRuns(tx, run.projectId);
      assertConcurrentRunQuota({
        activeRuns,
        effective: await projectEntitlementsPg(tx, run.projectId),
      });
      previousStatus = run.status;
      run.status = transitionRun(run.status, 'STARTING');
      await updateRunStatus(tx, run.id, run.status);
      reserved = true;
    }

    const claimed = await claimLeaseRow(tx, lease.id, claimedAt);
    if (!claimed) {
      if (run && reserved && previousStatus !== undefined) {
        run.status = previousStatus;
        await updateRunStatus(tx, run.id, previousStatus);
      }
      throw new DomainError('LEASE_REPLAY', 'Lease already claimed');
    }

    const pledge = await lookupPledgeById(tx, claimed.pledgeId);
    if (pledge) {
      const next = transitionPledge(pledge.status, 'RUNNING');
      await updatePledgeStatus(tx, pledge.id, next);
    }
    return { lease: claimed, run };
  });
}

export async function appendRunEvent(
  ctx: PgContext,
  runId: string,
  type: string,
  body: string,
  leaseToken?: string,
): Promise<RunEvent> {
  const tokenHash = await requireLeaseToken(leaseToken);
  return withActor(ctx.pool, null, async (tx) => {
    return appendRunEventTx(tx, ctx, runId, type, body, 'runner', tokenHash);
  });
}

export async function markRunRunning(
  ctx: PgContext,
  runId: string,
  leaseToken?: string,
): Promise<ExecutionRun> {
  const tokenHash = await requireLeaseToken(leaseToken);
  return withActor(ctx.pool, null, async (tx) => {
    const run = await requireRunForToken(tx, runId, tokenHash);
    const status = transitionRun(run.status, 'RUNNING');
    await runnerSetRunStatus(tx, run.id, status, tokenHash);
    return { ...run, status };
  });
}

export async function checkpointRun(
  ctx: PgContext,
  runId: string,
  checkpoint: string,
  leaseToken?: string,
): Promise<ExecutionRun> {
  const tokenHash = await requireLeaseToken(leaseToken);
  return withActor(ctx.pool, null, async (tx) => {
    const run = await requireRunForToken(tx, runId, tokenHash);
    await runnerSetRunCheckpoint(tx, run.id, checkpoint, tokenHash);
    await appendRunEventTx(tx, ctx, runId, 'checkpoint', checkpoint, 'runner', tokenHash);
    return { ...run, checkpoint };
  });
}

export async function blockProviderLimit(
  ctx: PgContext,
  runId: string,
  summary: string,
  leaseToken?: string,
): Promise<ExecutionRun> {
  const tokenHash = await requireLeaseToken(leaseToken);
  return withActor(ctx.pool, null, async (tx) => {
    const run = await requireRunForToken(tx, runId, tokenHash);
    const status = transitionRun(run.status, 'BLOCKED_PROVIDER_LIMIT');
    await runnerSetRunStatus(tx, run.id, status, tokenHash);
    await appendRunEventTx(tx, ctx, runId, 'provider_limit', summary, 'runner', tokenHash);
    return { ...run, status };
  });
}

export async function completeSimulatedRun(
  ctx: PgContext,
  runId: string,
  leaseToken?: string,
): Promise<{ run: ExecutionRun; pullRequest: DraftPullRequest }> {
  const tokenHash = await requireLeaseToken(leaseToken);
  return withActor(ctx.pool, null, async (tx) => {
    const run = await requireRunForToken(tx, runId, tokenHash);
    const ownerId = await tx.query<{ lookup_project_owner_for_lease_token: string | null }>(
      'SELECT lookup_project_owner_for_lease_token($1, $2)',
      [tokenHash, run.runnerId],
    );
    const owner = ownerId.rows[0]?.lookup_project_owner_for_lease_token;
    if (owner) await setActor(tx, owner);
    const task = await lookupTaskById(tx, run.taskId);
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found');
    const project = await loadProjectById(tx, run.projectId);
    const branch = `agent/${task.id.slice(0, 8)}`;
    await runnerSetRunBranch(tx, run.id, branch, tokenHash);
    await appendRunEventTx(tx, ctx, runId, 'git.branch', branch, 'runner', tokenHash);
    await appendRunEventTx(tx, ctx, runId, 'tests', 'simulated tests passed', 'runner', tokenHash);
    const pr = await ctx.adapters.github.createDraftPullRequest({
      repositoryId: task.fields.repositoryId ?? project.id,
      repositoryName: `${project.slug}/repo`,
      base: 'main',
      head: branch,
      title: task.title,
      body: 'Draft PR from local runner. Auto-merge is disabled.',
      taskId: task.id,
      runId,
    });
    await tx.query(`SELECT runner_insert_pull($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [
      run.id,
      pr.id,
      project.id,
      pr.number,
      pr.title,
      true,
      pr.state,
      pr.htmlUrl,
      tokenHash,
    ]);
    const status = transitionRun(run.status, 'COMPLETED');
    await runnerCompleteRun(tx, run.id, pr.id, status, tokenHash);
    const pledge = await lookupPledgeById(tx, run.pledgeId);
    if (pledge) {
      await runnerSetPledgeStatus(tx, pledge.id, transitionPledge(pledge.status, 'COMPLETED'), tokenHash);
    }
    let taskStatus = task.status;
    if (taskStatus === 'READY') taskStatus = transitionTask(taskStatus, 'CLAIMED');
    if (taskStatus === 'CLAIMED') taskStatus = transitionTask(taskStatus, 'IN_PROGRESS');
    if (taskStatus === 'BLOCKED') taskStatus = transitionTask(taskStatus, 'IN_PROGRESS');
    if (taskStatus === 'IN_PROGRESS') taskStatus = transitionTask(taskStatus, 'IN_REVIEW');
    if (taskStatus !== task.status) {
      await runnerSetTaskStatus(tx, task.id, taskStatus, tokenHash);
    }
    await appendRunEventTx(tx, ctx, runId, 'pr.draft', pr.htmlUrl, 'runner', tokenHash);
    if (pledge?.contributorId) {
      await tx.query('SELECT runner_insert_notification($1, $2, $3, $4, $5, $6, $7)', [
        run.id,
        createId('ntf'),
        pledge.contributorId,
        'Draft PR opened',
        pr.htmlUrl,
        now(),
        tokenHash,
      ]);
    }
    return {
      run: { ...run, branch, pullRequestId: pr.id, status },
      pullRequest: pr,
    };
  });
}

async function requireRunForToken(
  tx: PoolClient,
  runId: string,
  tokenHash: string,
): Promise<ExecutionRun> {
  const result = await tx.query('SELECT * FROM lookup_run_by_lease_token_hash($1)', [tokenHash]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('FORBIDDEN', 'Lease token required');
  const run = mapRun(row);
  if (run.id !== runId) throw new DomainError('FORBIDDEN', 'Lease token required');
  return run;
}

export async function cancelRun(
  ctx: PgContext,
  userId: string,
  runId: string,
): Promise<ExecutionRun> {
  return withActor(ctx.pool, userId, async (tx) => {
    let run = await requireRun(tx, runId);
    await requireCapPg(tx, userId, run.projectId, 'run.cancel');
    // Serialize retries before deciding whether to append the cancellation event.
    await tx.query('SELECT id FROM runs WHERE id = $1 FOR UPDATE', [runId]);
    run = await requireRun(tx, runId);
    if (run.status === 'CANCELLED') return run;
    const status = transitionRun(run.status, 'CANCELLED');
    await updateRunStatus(tx, run.id, status);
    await appendRunEventTx(tx, ctx, runId, 'cancelled', `cancelled by ${userId}`);
    return { ...run, status };
  });
}

export async function getScopedRun(
  ctx: PgContext,
  projectSlug: string,
  runId: string,
  userId: string | null,
): Promise<{ project: Project; run: ExecutionRun }> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, userId);
    const result = await tx.query('SELECT * FROM runs WHERE id = $1 AND project_id = $2', [
      runId,
      project.id,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Run not found');
    return { project, run: mapRun(row) };
  });
}

export async function getScopedPull(
  ctx: PgContext,
  projectSlug: string,
  pullNumber: string,
  userId: string | null,
): Promise<{ project: Project; pull: PullRequestCache }> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, userId);
    const result = await tx.query('SELECT * FROM pulls WHERE project_id = $1', [project.id]);
    const pull = (result.rows as Record<string, unknown>[])
      .map(mapPull)
      .find((item) => String(item.number) === pullNumber);
    if (!pull) throw new DomainError('NOT_FOUND', 'Pull request not found');
    return { project, pull };
  });
}

export async function reviewPullRequest(
  ctx: PgContext,
  userId: string,
  projectId: string,
  pullRequestId: string,
  approved: boolean,
): Promise<PullRequestCache> {
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'pr.review');
    const result = await tx.query('SELECT * FROM pulls WHERE id = $1 AND project_id = $2', [
      pullRequestId,
      projectId,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Pull request not found');
    const pr = mapPull(row);
    const state = approved ? 'approved' : 'changes_requested';
    await tx.query('UPDATE pulls SET state = $2 WHERE id = $1', [pr.id, state]);
    if (approved) {
      const runResult = await tx.query(
        'SELECT * FROM runs WHERE pull_request_id = $1 AND project_id = $2',
        [pullRequestId, projectId],
      );
      const runRow = runResult.rows[0] as Record<string, unknown> | undefined;
      if (runRow) {
        const run = mapRun(runRow);
        const task = await lookupTaskById(tx, run.taskId);
        if (task && task.status === 'IN_REVIEW' && task.projectId === projectId) {
          await tx.query('UPDATE tasks SET status = $2 WHERE id = $1', [
            task.id,
            transitionTask(task.status, 'DONE'),
          ]);
        }
      }
    }
    return { ...pr, state };
  });
}

export async function listPersonalRunners(ctx: PgContext, userId: string): Promise<RunnerSummary[]> {
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query('SELECT * FROM runners WHERE owner_user_id = $1', [userId]);
    return (result.rows as Record<string, unknown>[]).map((row) => toRunnerSummary(mapRunner(row)));
  });
}

export async function listProjectPulls(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectPullListView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM pulls WHERE project_id = $1', [project.id]);
    return {
      project,
      pulls: (result.rows as Record<string, unknown>[]).map((row) => toPullSummary(mapPull(row))),
    };
  });
}

export async function getScopedPullView(
  ctx: PgContext,
  projectSlug: string,
  pullNumber: string,
  viewerId: string | null,
): Promise<ScopedPullView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM pulls WHERE project_id = $1', [project.id]);
    const pull = (result.rows as Record<string, unknown>[])
      .map(mapPull)
      .find((item) => String(item.number) === pullNumber);
    if (!pull) throw new DomainError('NOT_FOUND', 'Pull request not found');
    const runResult = await tx.query('SELECT * FROM runs WHERE pull_request_id = $1', [pull.id]);
    const runRow = runResult.rows[0] as Record<string, unknown> | undefined;
    const run = runRow ? mapRun(runRow) : null;
    const events = run
      ? (
          await tx.query('SELECT * FROM run_events WHERE run_id = $1 ORDER BY seq', [run.id])
        ).rows.map((raw) => {
          const row = raw as Record<string, unknown>;
          return {
            id: asText(row.id, 'id'),
            seq: asEpoch(row.seq),
            type: asText(row.type, 'type'),
            body: asText(row.body, 'body'),
          };
        })
      : [];
    const canReview = viewerId
      ? (await projectOrgCapabilitiesPg(tx, viewerId, project)).has('pr.review')
      : false;
    return {
      project,
      pull: toPullSummary(pull),
      run: run ? toRunSummary(run) : null,
      events,
      canReview,
    };
  });
}

export async function getScopedRunView(
  ctx: PgContext,
  projectSlug: string,
  runId: string,
  viewerId: string | null,
): Promise<ScopedRunView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const runResult = await tx.query('SELECT * FROM runs WHERE id = $1 AND project_id = $2', [
      runId,
      project.id,
    ]);
    const runRow = runResult.rows[0] as Record<string, unknown> | undefined;
    if (!runRow) throw new DomainError('NOT_FOUND', 'Run not found');
    const run = mapRun(runRow);
    const events = (
      await tx.query('SELECT * FROM run_events WHERE run_id = $1 ORDER BY seq', [run.id])
    ).rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      return {
        id: asText(row.id, 'id'),
        seq: asEpoch(row.seq),
        type: asText(row.type, 'type'),
        body: asText(row.body, 'body'),
      };
    });
    const pullRow = run.pullRequestId
      ? ((await tx.query('SELECT * FROM pulls WHERE id = $1', [run.pullRequestId])).rows[0] as
          | Record<string, unknown>
          | undefined)
      : undefined;
    const taskRow = (await tx.query('SELECT * FROM tasks WHERE id = $1', [run.taskId])).rows[0] as
      | Record<string, unknown>
      | undefined;
    const canCancel = viewerId
      ? (await projectOrgCapabilitiesPg(tx, viewerId, project)).has('run.cancel')
      : false;
    const task = taskRow ? mapTask(taskRow) : null;
    const names = await loadPublicProfiles(tx, task?.claim ? [task.claim.userId] : []);
    return {
      project,
      run: toRunSummary(run),
      events,
      pull: pullRow ? toPullSummary(mapPull(pullRow)) : null,
      task: task ? toTaskSummary(task, task.claim ? names.get(task.claim.userId) : undefined) : null,
      canCancel,
    };
  });
}

export async function getRunExecution(
  ctx: PgContext,
  projectSlug: string,
  runId: string,
  viewerId: string | null,
): Promise<RunExecutionView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const runResult = await tx.query('SELECT * FROM runs WHERE id = $1 AND project_id = $2', [
      runId,
      project.id,
    ]);
    const runRow = runResult.rows[0] as Record<string, unknown> | undefined;
    if (!runRow) throw new DomainError('NOT_FOUND', 'Run not found');
    const run = mapRun(runRow);
    const leaseRow = (await tx.query('SELECT * FROM leases WHERE run_id = $1', [run.id])).rows[0] as
      | Record<string, unknown>
      | undefined;
    const lease = leaseRow ? mapLease(leaseRow) : undefined;
    const manifestRow = lease
      ? ((await tx.query('SELECT * FROM manifests WHERE id = $1', [lease.manifestId])).rows[0] as
          | Record<string, unknown>
          | undefined)
      : undefined;
    return {
      run: toRunSummary(run),
      lease: lease ? { id: lease.id, revokedAt: lease.revokedAt } : undefined,
      manifest: manifestRow
        ? {
            digest: asText(manifestRow.digest, 'digest'),
            manifest: asJson<ExecutionManifest>(manifestRow.manifest, 'manifest'),
          }
        : undefined,
    };
  });
}
