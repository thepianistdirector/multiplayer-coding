import { requireNotSuperseded } from '../task-supersession.js';
import * as taskPublications from './task-publications.js';
import { getProjectRepositoryConnection } from './source-control.js';
import { capabilitiesForProjectRole, CLAIM_LASTS_MS, DomainError, executionRelevantChanged, sha256Hex, hashTaskRevision, invalidatePledgeOnRevisionChange, PLEDGE_STATUSES, TASK_STATUSES, type PledgeStatus, type TaskRevisionFields, type TaskStatus } from '@multiplayer/domain';
import { createId, now } from '../ids.js';
import type { NewQuestOptions, Project, Task, TaskModelRequirement, TaskReleaseReceipt } from '../models.js';
import { requireClaimablePublicationState, requireClosedPrerequisites, normalizeTaskNote, normalizeTaskModelRequirement, requireCurrentTaskModelRequirement } from '../task-claims.js';
import type { ProjectHomeView, ProjectTaskListView, ScopedTaskView } from '../query-types.js';
import { toTaskSummary } from '../query-types.js';
import { asEpoch, assertChildVisibleByGuc, findProjectMember, loadPublicProfiles, loadPublicProfileSummaries, loadProjectById, loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { createTaskWorkBrief, type TaskWorkBrief } from '../task-work-brief.js';
import { withActor, withService } from './client.js';
import { questGauntletSettingsFor, saveQuestGauntletSettings } from './gauntlet-settings.js';
import { requireGauntletSettings } from '../gauntlet.js';
import { joinCommunityTx } from './social.js';
import { CLAIMABLE, OPEN_PREREQUISITES, taskPublicationDetails } from './task-list-page.js';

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

function asTaskStatus(value: string): TaskStatus {
  if ((TASK_STATUSES as readonly string[]).includes(value)) return value as TaskStatus;
  throw new DomainError('INVALID_STATE', 'Invalid task status');
}

function asPledgeStatus(value: string): PledgeStatus {
  if ((PLEDGE_STATUSES as readonly string[]).includes(value)) return value as PledgeStatus;
  throw new DomainError('INVALID_STATE', 'Invalid pledge status');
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
    ...(row.completion ? { completion: row.completion as NonNullable<Task['completion']> } : {}),
    createdAt: asEpoch(row.created_at),
  };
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
  const profiles = await loadPublicProfileSummaries(tx, task.claim ? [task.claim.userId] : []);
  const claimant = task.claim ? profiles.get(task.claim.userId) : undefined;
  const publication = await taskPublicationDetails(tx, task.projectId, task.id);
  const summary = toTaskSummary(task, claimant?.displayName);
  if (summary.claim && claimant) summary.claim.username = claimant.username;
  return { ...summary, ...(publication ? { publication } : {}) };
}

/**
 * The fields a quest is published with. The Gauntlet only treats a pull request as a quest's when the quest
 * names the Tanduna connection of the repository it was opened in, so a quest published without that could
 * never pass. A quest that names no repository gets the project's; one that names anything else is refused.
 */
async function publishableFields(tx: PoolClient, projectId: string, fields: TaskRevisionFields): Promise<TaskRevisionFields> {
  // A project has at most one connected repository.
  const result = await tx.query<{ id: string }>('SELECT id FROM public.lookup_repository_connection_guarded($1)', [projectId]);
  const connectionId = result.rows[0]?.id;
  if (!connectionId) {
    throw new DomainError(
      'INVALID_STATE',
      'Connect a GitHub repository to this project before publishing. The Gauntlet only checks pull requests in the project’s connected repository, so no pull request for this quest could pass. Keep it as a draft until then.',
      { reason: 'repository-missing' },
    );
  }
  if (fields.repositoryId === null) return { ...fields, repositoryId: connectionId };
  if (fields.repositoryId === connectionId) return fields;
  throw new DomainError(
    'INVALID_INPUT',
    'fields.repositoryId is not this project’s connected repository, so no pull request for this quest could pass the Gauntlet. Send repository.connectionId from tanduna.projects.get, or null to use the connected repository. A GitHub repository ID is not a connection ID.',
    { reason: 'repository-mismatch', argument: 'fields.repositoryId', nextTool: 'tanduna.projects.get' },
  );
}

export async function createTask(
  ctx: PgContext,
  userId: string,
  projectId: string,
  input: TaskRevisionFields,
  options: NewQuestOptions = {},
): Promise<Task> {
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'task.create');
    // A draft keeps whatever it names; the check belongs to the moment a quest goes on the board.
    const fields = options.publish ? await publishableFields(tx, projectId, input) : input;
    const settings = options.sizeClass === undefined
      ? null
      : requireGauntletSettings({ sizeClass: options.sizeClass, maxChangedLines: null, budgetReason: null });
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
    // In the same transaction: a retried create never leaves a stray draft behind.
    if (settings) await saveQuestGauntletSettings(tx, projectId, task.id, userId, settings);
    if (options.publish) await tx.query("UPDATE task_publication_entries SET state = 'PUBLISHED' WHERE task_id = $1", [task.id]);
    return task;
  });
}

/** Puts a draft quest on the board in one step. Asking again for a published quest changes nothing. */
export async function publishQuest(ctx: PgContext, userId: string, taskId: string): Promise<Task> {
  return withActor(ctx.pool, userId, async (tx) => {
    const initial = mapTask(await loadTaskRow(tx, taskId));
    await requireCapPg(tx, userId, initial.projectId, 'task.create');
    const task = await lockTask(tx, taskId);
    requireNotSuperseded(task);
    const entry = await tx.query<{ state: string }>(
      'SELECT state FROM task_publication_entries WHERE task_id = $1 FOR UPDATE',
      [taskId],
    );
    const state = entry.rows[0]?.state;
    if (state === 'SUBMITTED') {
      // Nothing can finish or withdraw an old plan any more, so the way forward is a new quest.
      throw new DomainError('INVALID_STATE', 'This quest is in an old plan that never finished review, so it cannot be published. Create a new quest with the same text.');
    }
    if (state === 'DRAFT') {
      const fields = await publishableFields(tx, task.projectId, task.fields);
      if (fields !== task.fields) {
        // The draft named no repository: it is published as a new revision that names the project's.
        task.revision += 1;
        task.revisionId = createId('trev');
        task.revisionHash = await hashTaskRevision(fields);
        task.fields = fields;
        await tx.query(
          'UPDATE tasks SET revision = $2, revision_id = $3, revision_hash = $4, fields = $5::jsonb WHERE id = $1',
          [taskId, task.revision, task.revisionId, task.revisionHash, JSON.stringify(fields)],
        );
      }
      await tx.query("UPDATE task_publication_entries SET state = 'PUBLISHED' WHERE task_id = $1", [taskId]);
    }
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
    let member = await findProjectMember(tx, initial.projectId, userId);
    if (!member && (await loadProjectById(tx, initial.projectId)).visibility === 'PUBLIC') {
      // Claiming a public quest joins the project. A refused claim rolls the join back with it.
      await joinCommunityTx(tx, userId, initial.projectId);
      member = await findProjectMember(tx, initial.projectId, userId);
    }
    if (!member || !capabilitiesForProjectRole(member.role).has('channel.write')) {
      throw new DomainError('FORBIDDEN', 'Project membership with channel.write is required');
    }
    const task = await lockTask(tx, taskId);
    await taskPublications.requireTaskPublicationVisible(tx, await loadProjectById(tx, task.projectId), task, userId);
    const publication = await tx.query<{ state: string }>('SELECT state FROM task_publication_entries WHERE task_id = $1', [task.id]);
    requireClaimablePublicationState(publication.rows[0]?.state);
    if (task.status === 'CLAIMED' && task.claim?.userId === userId && now() - task.claim.claimedAt < CLAIM_LASTS_MS) return task;
    const open = await tx.query<{ id: string }>(
      `SELECT pending.id FROM tasks t JOIN task_publication_entries e ON e.task_id=t.id
       CROSS JOIN LATERAL (${OPEN_PREREQUISITES}) pending WHERE t.id=$1`,
      [task.id],
    );
    requireClosedPrerequisites(open.rows.map((row) => row.id));
    // A claim younger than 48 hours still holds. For an older one the database decides: its pull request keeps it.
    if (task.claim ? now() - task.claim.claimedAt < CLAIM_LASTS_MS : task.status !== 'BACKLOG' && task.status !== 'READY') {
      throw new DomainError('INVALID_STATE', 'Task cannot be claimed in its current state');
    }
    try {
      const result = await tx.query('SELECT * FROM claim_task_guarded($1, $2, $3)', [taskId, normalizeTaskNote(note), now()]);
      const row = result.rows[0] as Record<string, unknown> | undefined;
      if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
      return mapTask(row);
    } catch (error) {
      if ((error as { code?: string }).code === '22023') {
        throw new DomainError('INVALID_STATE', 'Task cannot be claimed in its current state');
      }
      throwTaskClaimError(error);
    }
  });
}

/** The periodic sweep: ends claims older than 48 hours with no pull request from their holder. Returns how many. */
export async function releaseExpiredClaims(ctx: PgContext): Promise<number> {
  return withService(ctx.servicePool, null, async (tx) => {
    const result = await tx.query<{ released: number }>('SELECT release_expired_claims($1) AS released', [now()]);
    return result.rows[0]?.released ?? 0;
  });
}

/** Closes a quest as done with the pull request that merged it. Asking again changes nothing. */
export async function markQuestDone(ctx: PgContext, userId: string, taskId: string, pullNumber: number): Promise<Task> {
  if (!Number.isSafeInteger(pullNumber) || pullNumber < 1 || pullNumber > 2_000_000_000) {
    throw new DomainError('INVALID_INPUT', 'Give the number of the pull request that merged this quest');
  }
  return withActor(ctx.pool, userId, async (tx) => {
    try {
      const result = await tx.query('SELECT * FROM mark_quest_done_guarded($1, $2, $3)', [taskId, pullNumber, now()]);
      const row = result.rows[0] as Record<string, unknown> | undefined;
      if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
      return mapTask(row);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Only maintainers can mark a quest done');
      if (code === '22023') throw new DomainError('INVALID_STATE', 'Only an open published quest can be marked done');
      throw error;
    }
  });
}

function throwTaskClaimError(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === '54000') {
    throw new DomainError('INVALID_STATE', 'You already hold three quests in this project. Finish or release one first.', { reason: 'claim-limit' });
  }
  if (code === '22023') throw new DomainError('INVALID_STATE', 'Task cannot change its claim in the current state');
  if (code === '22001') throw new DomainError('INVALID_INPUT', 'Task note must contain at most 280 characters');
  if (code === '42501') throw new DomainError('FORBIDDEN', 'Project capability is required');
  throw error;
}

// A claim can return to the same holder without changing the task revision. The task
// generation (0086) changes on every update, including a release and a new claim.
function claimVersion(slug: string, taskId: string, generation: unknown) {
  return sha256Hex(JSON.stringify([slug, taskId, String(generation)]));
}

export async function releaseTaskClaim(
  ctx: PgContext,
  userId: string,
  taskId: string,
  expected?: { projectSlug: string; version: string },
): Promise<Task | TaskReleaseReceipt> {
  return withActor(ctx.pool, userId, async (tx) => {
    try {
      if (expected) {
        // Hold the same row until the existing database function checks the actor and releases it.
        const result = await tx.query(
          `SELECT t.quest_plan_generation FROM tasks t JOIN projects p ON p.id = t.project_id
           WHERE t.id = $1 AND p.slug = $2 FOR UPDATE OF t`,
          [taskId, expected.projectSlug],
        );
        const row = result.rows[0];
        if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
        if (expected.version !== await claimVersion(expected.projectSlug, taskId, row.quest_plan_generation))
          throw new DomainError('CONFLICT', 'This claim changed.');
      }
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

export async function releaseOwnTaskClaim(ctx: PgContext, userId: string, taskId: string): Promise<boolean> {
  return withActor(ctx.pool, userId, async (tx) => {
    try {
      // The holder check and the release run under one row lock in the database (0076).
      const result = await tx.query<{ released: boolean }>('SELECT release_own_task_claim_guarded($1) AS released', [taskId]);
      return result.rows[0]?.released === true;
    } catch (error) {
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

export async function getScopedTask(
  ctx: PgContext,
  projectSlug: string,
  taskId: string,
  userId: string | null,
): Promise<{ project: Project; task: Task; available: boolean }> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, userId);
    // Read status, claim and prerequisite eligibility from the same snapshot as the task.
    const result = await tx.query(
      `SELECT t.*, ${CLAIMABLE} AS quest_available
       FROM tasks t LEFT JOIN task_publication_entries e ON e.task_id = t.id
       WHERE t.id = $1 AND t.project_id = $2`,
      [taskId, project.id],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Task not found');
    const task = mapTask(row);
    await taskPublications.requireTaskPublicationVisible(tx, project, task, userId);
    return { project, task, available: row.quest_available === true };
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
  const { publication, reviewedHash, gauntletSettings } = await withActor(ctx.pool, viewerId, async (tx) => ({
    publication: await taskPublicationDetails(tx, project.id, task.id),
    reviewedHash: await taskPublications.reviewedTaskHash(tx, task.id),
    gauntletSettings: await questGauntletSettingsFor(tx, task.id),
  }));
  const repository = await getProjectRepositoryConnection(ctx, projectSlug, viewerId);
  return createTaskWorkBrief(project, task, task.claim ? names.get(task.claim.userId) : undefined, publication, repository, reviewedHash, gauntletSettings);
}

export async function listProjectHome(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectHomeView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const members = await tx.query('SELECT 1 FROM project_members WHERE project_id = $1', [
      project.id,
    ]);
    return {
      project,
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
    return {
      project,
      task: await taskSummary(tx, task),
      ...(viewerId && task.claim && task.status === 'CLAIMED' && task.claim.userId !== viewerId
        ? { claimVersion: await claimVersion(project.slug, task.id, taskRow.quest_plan_generation) }
        : {}),
      pledges: pledges.rows.map((pledge) => ({
        id: pledge.id,
        status: pledge.status,
        adapter: pledge.adapter,
        taskRevisionHash: pledge.task_revision_hash,
      })),
    };
  });
}
