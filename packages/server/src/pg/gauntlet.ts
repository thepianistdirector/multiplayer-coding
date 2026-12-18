/** Postgres storage for the Gauntlet (migration 0059). Shared logic lives in ../gauntlet.ts. */
import { DomainError, GAUNTLET_CHECK_NAME, type GauntletCheck, type GauntletSettings } from '@multiplayer/domain';
import { gateTriggerFromWebhook } from '@multiplayer/github';
import { loadConfig } from '@multiplayer/config';
import {
  queueGauntletTrigger,
  runRequestedPulls,
  isQuestOpen,
  questGauntletView,
  reconcileGauntlet as reconcileShared,
  requireGauntletSettings,
  rerunGauntletPull,
  type GauntletOutcome,
  type GauntletPullRecord,
  type GauntletStore,
  type ClaimedQuest,
  REVIEW_QUEUE_PAGE_SIZE,
  type ReviewQueueItem,
  type ReviewQueuePage,
  type PublicQuestRecord,
  type QuestGauntletView,
  type QuestRule,
} from '../gauntlet.js';
import { PULL_ACTIVITY_COLUMNS, readPullActivity, REVIEWABLE_HEAD } from './pull-activity.js';
import { requireNotSuperseded } from '../task-supersession.js';
import { projectOrgCapabilitiesPg } from './authz.js';
import { withActor, withService, type PgContext, type PoolClient } from './client.js';
import { getScopedTask } from './governance.js';
import { getPublicProject } from './identity.js';
import { questGauntletSettingsFor, saveQuestGauntletSettings, settingsFrom } from './gauntlet-settings.js';
import { connectionRow } from './source-control.js';

const PULL_COLUMNS = `id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id, linked_task_ids, title, html_url,
  pull_state, draft, head_sha, author_login, author_provider_user_id, status, checks, changed_lines, budget, evaluated_sha,
  requested_at, evaluated_at, evaluation_error, check_run_id, check_run_sha, publish_state, publish_error, published_at, created_at, updated_at`;
/** Writes go through PULL_COLUMNS; reads also return the re-run request (0060), which only requestPull and clearRerun write. */
const READ_COLUMNS = `${PULL_COLUMNS}, by_rule, rerun_seq, request_seq, evaluated_seq, rerun_attempt_seq, rerun_attempt_base`;
const PULL_KEY = `provider = 'github' AND provider_repository_id = $1 AND pull_number = $2`;
/** What app_user may read (0059 column grants): no error text, connection or author ids. */
const PUBLIC_PULL_COLUMNS = `id, provider, provider_repository_id, pull_number, project_id, task_id, title, html_url, pull_state, draft, head_sha,
  author_login, status, checks, changed_lines, budget, evaluated_sha, requested_at, evaluated_at, publish_state, published_at, created_at, updated_at`;

const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

function mapPull(row: Record<string, unknown>): GauntletPullRecord {
  return {
    id: String(row.id),
    provider: 'github',
    providerRepositoryId: String(row.provider_repository_id),
    pullNumber: Number(row.pull_number),
    projectId: String(row.project_id),
    connectionId: row.connection_id === undefined ? '' : String(row.connection_id),
    taskId: (row.task_id as string | null) ?? null,
    linkedTaskIds: (row.linked_task_ids as string[] | undefined) ?? [],
    byRule: row.by_rule === true,
    title: String(row.title),
    htmlUrl: String(row.html_url),
    pullState: row.pull_state as GauntletPullRecord['pullState'],
    draft: row.draft === true,
    headSha: String(row.head_sha),
    authorLogin: (row.author_login as string | null) ?? null,
    authorProviderUserId: (row.author_provider_user_id as string | null | undefined) ?? null,
    status: (row.status as GauntletPullRecord['status']) ?? null,
    checks: (row.checks as GauntletCheck[]) ?? [],
    changedLines: num(row.changed_lines),
    budget: num(row.budget),
    evaluatedSha: (row.evaluated_sha as string | null) ?? null,
    requestedAt: Number(row.requested_at),
    evaluatedAt: num(row.evaluated_at),
    evaluationError: (row.evaluation_error as string | null | undefined) ?? null,
    checkRunId: (row.check_run_id as string | null | undefined) ?? null,
    checkRunSha: (row.check_run_sha as string | null | undefined) ?? null,
    publishState: row.publish_state as GauntletPullRecord['publishState'],
    publishError: (row.publish_error as string | null | undefined) ?? null,
    publishedAt: num(row.published_at),
    rerunSeq: num(row.rerun_seq),
    requestSeq: Number(row.request_seq ?? 0),
    evaluatedSeq: Number(row.evaluated_seq ?? 0),
    rerunAttemptSeq: num(row.rerun_attempt_seq),
    rerunAttemptBase: (row.rerun_attempt_base as string | null | undefined) ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}


/** Retry rolled-back database transactions only. Never replay a provider action. */
export async function withGauntletWrite<T>(ctx: PgContext, operation: (tx: PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withService(ctx.servicePool, null, operation);
    } catch (error) {
      if (attempt >= 3 || !(error instanceof DomainError && error.code === 'CONFLICT')) throw error;
    }
  }
}

export function pgGauntletStore(ctx: PgContext, delivery?: PoolClient): GauntletStore {
  const service = <T>(fn: (tx: PoolClient) => Promise<T>) => delivery ? fn(delivery) : withService(ctx.servicePool, null, fn);
  const persist = <T>(fn: (tx: PoolClient) => Promise<T>) => delivery ? fn(delivery) : withGauntletWrite(ctx, fn);
  return {
    connections: (providerRepositoryId) =>
      service(async (tx) => {
        const result = await tx.query('SELECT * FROM gauntlet_repository_connections($1)', [providerRepositoryId]);
        return result.rows.map((row) => connectionRow(row as Record<string, unknown>));
      }),
    questRequiredBy: (projectIds, authorProviderUserId) =>
      service(async (tx) => {
        const result = await tx.query<{ rule: { projectId: string; projectSlug: string } | null }>('SELECT gauntlet_quest_required($1, $2) AS rule', [projectIds, authorProviderUserId]);
        return result.rows[0]?.rule ?? null;
      }),
    questIdStartingWith: (start, projectIds) =>
      service(async (tx) => {
        const result = await tx.query<{ id: string | null }>('SELECT gauntlet_quest_id($1, $2) AS id', [start, projectIds]);
        return result.rows[0]?.id ?? null;
      }),
    quest: (taskId) =>
      service(async (tx) => {
        const result = await tx.query<{ context: Record<string, unknown> | null }>('SELECT gauntlet_quest_context($1) AS context', [taskId]);
        const row = result.rows[0]?.context;
        if (!row) return null;
        const state = String(row.publicationState);
        const claimUserId = (row.claimUserId as string | null) ?? null;
        return {
          taskId: String(row.taskId),
          projectId: String(row.projectId),
          projectSlug: String(row.projectSlug),
          repositoryId: (row.repositoryId as string | null) ?? null,
          allowedPaths: row.allowedPaths as string[],
          prohibitedPaths: row.prohibitedPaths as string[],
          published: state === 'PUBLISHED' || state === 'LEGACY_UNREVIEWED',
          publishedReviewed: state === 'PUBLISHED',
          projectPublic: row.projectVisibility === 'PUBLIC',
          open: isQuestOpen({ status: String(row.status), supersession: row.superseded === true ? {} : null }),
          settings: settingsFrom(row.settings),
          claim: claimUserId
            ? { userId: claimUserId, holderName: (row.holderName as string | null) ?? 'Another contributor', holderProviderUserId: (row.holderProviderUserId as string | null) ?? null }
            : null,
        };
      }),
    findPull: (providerRepositoryId, pullNumber) =>
      service(async (tx) => {
        const result = await tx.query(`SELECT ${READ_COLUMNS} FROM gauntlet_pulls WHERE ${PULL_KEY}`, [providerRepositoryId, pullNumber]);
        return result.rows[0] ? mapPull(result.rows[0] as Record<string, unknown>) : null;
      }),
    findPullsByHead: (providerRepositoryId, headSha) =>
      service(async (tx) => {
        const result = await tx.query(`SELECT ${READ_COLUMNS} FROM gauntlet_pulls WHERE provider = 'github' AND provider_repository_id = $1 AND head_sha = $2 ORDER BY pull_number`, [providerRepositoryId, headSha]);
        return result.rows.map((row) => mapPull(row as Record<string, unknown>));
      }),
    linkedUser: (providerUserId) =>
      service(async (tx) => {
        const result = await tx.query<{ user_id: string }>(
          "SELECT user_id FROM source_control_identities WHERE provider = 'github' AND provider_user_id = $1",
          [providerUserId],
        );
        return result.rows[0]?.user_id ?? null;
      }),
    savePull: (record, { holder, clearRerunUpTo = null, questRecord = null } = {}) =>
      persist(async (tx) => {
        const result = await tx.query(
          `INSERT INTO gauntlet_pulls (${PULL_COLUMNS}, evaluated_seq, rerun_attempt_seq, rerun_attempt_base, by_rule)
           VALUES ($1,'github',$2,$3,$4,$5,$6,$7::text[],$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$31,$33,$34,$35)
           ON CONFLICT (provider, provider_repository_id, pull_number) DO UPDATE SET
             project_id = EXCLUDED.project_id, connection_id = EXCLUDED.connection_id, task_id = EXCLUDED.task_id,
             linked_task_ids = EXCLUDED.linked_task_ids, title = EXCLUDED.title, html_url = EXCLUDED.html_url,
             pull_state = EXCLUDED.pull_state, draft = EXCLUDED.draft, head_sha = EXCLUDED.head_sha,
             author_login = EXCLUDED.author_login, author_provider_user_id = EXCLUDED.author_provider_user_id,
             status = EXCLUDED.status, checks = EXCLUDED.checks, changed_lines = EXCLUDED.changed_lines, budget = EXCLUDED.budget,
             evaluated_sha = EXCLUDED.evaluated_sha, requested_at = GREATEST(gauntlet_pulls.requested_at, EXCLUDED.requested_at), evaluated_at = EXCLUDED.evaluated_at,
             evaluation_error = EXCLUDED.evaluation_error, check_run_id = EXCLUDED.check_run_id, check_run_sha = EXCLUDED.check_run_sha,
             publish_state = EXCLUDED.publish_state, publish_error = EXCLUDED.publish_error, published_at = EXCLUDED.published_at,
             updated_at = EXCLUDED.updated_at,
             evaluated_seq = GREATEST(gauntlet_pulls.evaluated_seq, EXCLUDED.evaluated_seq),
             rerun_attempt_seq = EXCLUDED.rerun_attempt_seq,
             rerun_attempt_base = EXCLUDED.rerun_attempt_base,
             by_rule = gauntlet_pulls.by_rule AND EXCLUDED.by_rule,
             rerun_seq = CASE WHEN $30::bigint IS NOT NULL AND gauntlet_pulls.rerun_seq <= $30::bigint
               THEN NULL ELSE gauntlet_pulls.rerun_seq END
           WHERE $32::text IS NULL OR gauntlet_pulls.lease_holder = $32::text`,
          [
            record.id,
            record.providerRepositoryId,
            record.pullNumber,
            record.projectId,
            record.connectionId,
            record.taskId,
            record.linkedTaskIds,
            record.title,
            record.htmlUrl,
            record.pullState,
            record.draft,
            record.headSha,
            record.authorLogin,
            record.authorProviderUserId,
            record.status,
            JSON.stringify(record.checks),
            record.changedLines,
            record.budget,
            record.evaluatedSha,
            record.requestedAt,
            record.evaluatedAt,
            record.evaluationError,
            record.checkRunId,
            record.checkRunSha,
            record.publishState,
            record.publishError,
            record.publishedAt,
            record.createdAt,
            record.updatedAt,
            clearRerunUpTo,
            record.evaluatedSeq,
            holder ?? null,
            record.rerunAttemptSeq,
            record.rerunAttemptBase,
            record.byRule,
          ],
        );
        // No row means another worker holds the pull request now: nothing was written.
        if ((result.rowCount ?? 0) === 0) return false;
        if (questRecord) {
          // Same transaction as the verdict; append-only, one per pull request.
          await tx.query(
            `INSERT INTO quest_records (id, user_id, project_id, task_id, provider, provider_repository_id, pull_number, html_url, merged_sha, merged_at, recorded_at)
             VALUES ($1,$2,$3,$4,'github',$5,$6,$7,$8,$9,$10)
             ON CONFLICT (provider, provider_repository_id, pull_number) DO NOTHING`,
            [
              questRecord.id,
              questRecord.userId,
              questRecord.projectId,
              questRecord.taskId,
              questRecord.providerRepositoryId,
              questRecord.pullNumber,
              questRecord.htmlUrl,
              questRecord.mergedSha,
              questRecord.mergedAt,
              questRecord.recordedAt,
            ],
          );
          // The insert's trigger (0072) closes the quest in this transaction; a replay inserts nothing.
        }
        return true;
      }),
    requestRerun: (providerRepositoryId, pullNumber, at, notAfter) =>
      service(async (tx) => {
        // One conditional update: a concurrent second ask re-checks requested_at after the first commits.
        const result = await tx.query(
          `UPDATE gauntlet_pulls SET requested_at = GREATEST(requested_at, $3), request_seq = request_seq + 1,
             rerun_seq = request_seq + 1, updated_at = GREATEST(updated_at, $3)
           WHERE provider = 'github' AND provider_repository_id = $1 AND pull_number = $2 AND pull_state = 'open' AND requested_at <= $4`,
          [providerRepositoryId, pullNumber, at, notAfter],
        );
        return (result.rowCount ?? 0) === 1;
      }),
    requestPull: (stub, at, rerun, pushedHeadSha = null) =>
      persist(async (tx) => {
        // Only the request is written on an existing row: a worker may be mid-pass on the rest of it.
        // A pushed head is part of the request: until it is judged, the stored verdict is for another commit.
        await tx.query(
          `INSERT INTO gauntlet_pulls (id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id, linked_task_ids,
             title, html_url, pull_state, draft, head_sha, checks, requested_at, publish_state, rerun_seq, created_at, updated_at, request_seq, by_rule)
           VALUES ($1,'github',$2,$3,$4,$5,$6,$7::text[],$8,$9,$10,$11,$12,'[]'::jsonb,$13,'NONE',$14,$15,$13,1,$17)
           ON CONFLICT (provider, provider_repository_id, pull_number) DO UPDATE SET
             requested_at = GREATEST(gauntlet_pulls.requested_at, EXCLUDED.requested_at),
             request_seq = gauntlet_pulls.request_seq + 1,
             updated_at = GREATEST(gauntlet_pulls.updated_at, EXCLUDED.requested_at),
             by_rule = gauntlet_pulls.by_rule AND EXCLUDED.by_rule,
             head_sha = COALESCE($18::text, gauntlet_pulls.head_sha),
             rerun_seq = CASE WHEN $16::boolean THEN gauntlet_pulls.request_seq + 1 ELSE gauntlet_pulls.rerun_seq END`,
          [
            stub.id,
            stub.providerRepositoryId,
            stub.pullNumber,
            stub.projectId,
            stub.connectionId,
            stub.taskId,
            stub.linkedTaskIds,
            stub.title,
            stub.htmlUrl,
            stub.pullState,
            stub.draft,
            stub.headSha,
            at,
            // The inserted row's request_seq is 1, so is the re-run it carries.
            rerun ? 1 : null,
            stub.createdAt,
            rerun,
            stub.byRule,
            pushedHeadSha,
          ],
        );
      }),
    dropPull: (record, holder) =>
      service(async (tx) => {
        const result = await tx.query('DELETE FROM gauntlet_pulls WHERE id = $1 AND lease_holder = $2 AND request_seq = $3', [
          record.id,
          holder,
          record.requestSeq,
        ]);
        return (result.rowCount ?? 0) === 1;
      }),
    acquirePull: (providerRepositoryId, pullNumber, holder, at, leaseMs) =>
      service(async (tx) => {
        // The row lock makes the check-and-take atomic across instances.
        const result = await tx.query(
          `UPDATE gauntlet_pulls SET lease_holder = $3, lease_until = $4::bigint + $5::bigint
           WHERE ${PULL_KEY} AND (lease_until IS NULL OR lease_until <= $4::bigint)
           RETURNING ${READ_COLUMNS}`,
          [providerRepositoryId, pullNumber, holder, at, leaseMs],
        );
        return result.rows[0] ? mapPull(result.rows[0] as Record<string, unknown>) : null;
      }),
    releasePull: (providerRepositoryId, pullNumber, holder) =>
      service(async (tx) => {
        await tx.query(`UPDATE gauntlet_pulls SET lease_holder = NULL, lease_until = NULL WHERE ${PULL_KEY} AND lease_holder = $3`, [
          providerRepositoryId,
          pullNumber,
          holder,
        ]);
        const result = await tx.query(`SELECT ${READ_COLUMNS} FROM gauntlet_pulls WHERE ${PULL_KEY}`, [providerRepositoryId, pullNumber]);
        return result.rows[0] ? mapPull(result.rows[0] as Record<string, unknown>) : null;
      }),
    renewPull: (providerRepositoryId, pullNumber, holder, at, leaseMs) =>
      service(async (tx) => {
        const result = await tx.query(
          `UPDATE gauntlet_pulls SET lease_until = $4::bigint + $5::bigint WHERE ${PULL_KEY} AND lease_holder = $3 RETURNING 1`,
          [providerRepositoryId, pullNumber, holder, at, leaseMs],
        );
        return (result.rowCount ?? 0) > 0;
      }),
    unfinishedPulls: (limit, at) =>
      service(async (tx) => {
        const result = await tx.query(
          `SELECT ${READ_COLUMNS} FROM gauntlet_pulls
           WHERE (evaluated_seq < request_seq
                  OR (pull_state = 'open' AND (evaluated_at IS NULL OR publish_state IN ('PENDING','FAILED') OR rerun_seq IS NOT NULL)))
             AND (lease_until IS NULL OR lease_until <= $2)
           ORDER BY updated_at, id LIMIT $1`,
          [limit, at],
        );
        return result.rows.map((row) => mapPull(row as Record<string, unknown>));
      }),
  };
}

/** Record the queued checks with the delivery. Run them only after commit. */
export async function queueWebhook(ctx: PgContext, tx: PoolClient, eventName: string, payload: unknown) {
  const trigger = gateTriggerFromWebhook(eventName, payload, GAUNTLET_CHECK_NAME);
  const gate = ctx.adapters.pullRequestGate;
  if (!trigger || !gate) return null;
  const requested = await queueGauntletTrigger(pgGauntletStore(ctx, tx), trigger);
  return () => runRequestedPulls(pgGauntletStore(ctx), gate, trigger.providerRepositoryId, requested, loadConfig().appUrl);
}

export async function reconcileGauntlet(ctx: PgContext, limit = 25): Promise<GauntletOutcome[]> {
  const gate = ctx.adapters.pullRequestGate;
  return gate ? reconcileShared(pgGauntletStore(ctx), gate, loadConfig().appUrl, limit) : [];
}


async function readView(tx: PoolClient, taskId: string, canManage: boolean): Promise<QuestGauntletView> {
  const settings = await questGauntletSettingsFor(tx, taskId);
  const result = await tx.query(
    `SELECT totals.*, detail.*,
              (SELECT g.pull_number
                 FROM tasks t
                 JOIN gauntlet_pulls g ON g.task_id=t.id AND g.project_id=t.project_id
                 JOIN LATERAL lookup_repository_connection_guarded(t.project_id) r
                   ON r.id=t.fields->>'repositoryId' AND r.provider=g.provider
                  AND r.provider_repository_id=g.provider_repository_id
                WHERE t.id=$1 AND t.status='DONE' AND g.pull_state='merged'
                  AND g.pull_number::text=t.completion->>'pullNumber') AS merged_reference
       FROM (SELECT ${PULL_ACTIVITY_COLUMNS} FROM gauntlet_pulls p WHERE p.task_id=$1) totals
       LEFT JOIN (
         SELECT ${PUBLIC_PULL_COLUMNS} FROM gauntlet_pulls WHERE task_id=$1
         ORDER BY (pull_state='open') DESC, updated_at DESC, id LIMIT 50
       ) detail ON true
       ORDER BY (detail.pull_state='open') DESC, detail.updated_at DESC, detail.id`,
    [taskId],
  );
  const rows = result.rows as Record<string, unknown>[];
  const activity = { ...readPullActivity(rows[0]!), mergedReference: num(rows[0]!.merged_reference) };
  return questGauntletView(taskId, settings, canManage, rows.filter((row) => row.id != null).map(mapPull), activity);
}

export async function getQuestGauntlet(ctx: PgContext, projectSlug: string, taskId: string, viewerId: string | null): Promise<QuestGauntletView> {
  const { project, task } = await getScopedTask(ctx, projectSlug, taskId, viewerId);
  return withActor(ctx.pool, viewerId, async (tx) => {
    const canManage = viewerId !== null && (await projectOrgCapabilitiesPg(tx, viewerId, project)).has('task.create');
    return readView(tx, task.id, canManage);
  });
}

export async function getQuestRule(ctx: PgContext, projectSlug: string, viewerId: string | null): Promise<QuestRule> {
  const project = await getPublicProject(ctx, projectSlug, viewerId);
  return withActor(ctx.pool, viewerId, async (tx) => {
    const saved = await tx.query<{ require_quest: boolean }>('SELECT require_quest FROM gauntlet_project_rules WHERE project_id = $1', [project.id]);
    const canChange = viewerId !== null && (await projectOrgCapabilitiesPg(tx, viewerId, project)).has('task.create');
    return { requireQuest: saved.rows[0]?.require_quest ?? false, canChange };
  });
}

export async function setQuestRule(ctx: PgContext, actorId: string, projectSlug: string, requireQuest: boolean): Promise<void> {
  const project = await getPublicProject(ctx, projectSlug, actorId);
  await withActor(ctx.pool, actorId, async (tx) => {
    if (!(await projectOrgCapabilitiesPg(tx, actorId, project)).has('task.create')) {
      throw new DomainError('FORBIDDEN', 'Only maintainers can change which pull requests need a quest');
    }
    await tx.query(
      `INSERT INTO gauntlet_project_rules (project_id, require_quest, updated_by, updated_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (project_id) DO UPDATE SET require_quest = EXCLUDED.require_quest, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
      [project.id, requireQuest, actorId, Date.now()],
    );
  });
}

export async function setQuestGauntletSettings(
  ctx: PgContext,
  actorId: string,
  projectSlug: string,
  taskId: string,
  input: GauntletSettings | null,
): Promise<QuestGauntletView> {
  const settings = requireGauntletSettings(input);
  const { project, task } = await getScopedTask(ctx, projectSlug, taskId, actorId);
  return withActor(ctx.pool, actorId, async (tx) => {
    if (!(await projectOrgCapabilitiesPg(tx, actorId, project)).has('task.create')) {
      throw new DomainError('FORBIDDEN', 'Only maintainers can change the Gauntlet rules for a quest');
    }
    requireNotSuperseded(task);
    if (settings === null) {
      await tx.query('DELETE FROM quest_gauntlet_settings WHERE task_id = $1', [task.id]);
    } else {
      await saveQuestGauntletSettings(tx, project.id, task.id, actorId, settings);
    }
    return readView(tx, task.id, true);
  });
}

/** Maintainers (task.create) re-check one of the quest's pull requests without a new push. */
export async function rerunQuestGauntlet(
  ctx: PgContext,
  actorId: string,
  projectSlug: string,
  taskId: string,
  pullNumber: number,
): Promise<QuestGauntletView> {
  const { project, task } = await getScopedTask(ctx, projectSlug, taskId, actorId);
  const rows = await withActor(ctx.pool, actorId, async (tx) => {
    if (!(await projectOrgCapabilitiesPg(tx, actorId, project)).has('task.create')) {
      throw new DomainError('FORBIDDEN', 'Only maintainers can re-run the Gauntlet for a quest');
    }
    // Only columns readers may see; the service store reads the full row.
    const result = await tx.query('SELECT provider_repository_id FROM gauntlet_pulls WHERE task_id = $1 AND pull_number = $2', [task.id, pullNumber]);
    return result.rows.map((row: Record<string, unknown>) => String(row.provider_repository_id));
  });
  if (rows.length !== 1) throw new DomainError('NOT_FOUND', 'Pull request not found for this quest');
  const gate = ctx.adapters.pullRequestGate;
  if (!gate) throw new DomainError('INVALID_STATE', 'GitHub checks are not connected here.', { reason: 'gate-unavailable' });
  await rerunGauntletPull(pgGauntletStore(ctx), gate, rows[0]!, pullNumber, loadConfig().appUrl);
  return getQuestGauntlet(ctx, projectSlug, taskId, actorId);
}

// Home and both review queues use the same current-head and maintainer checks.
const REVIEWABLE_PULLS = `FROM gauntlet_pulls p
 JOIN projects pr ON pr.id = p.project_id
 JOIN tasks t ON t.id = p.task_id AND t.project_id = p.project_id
WHERE ${REVIEWABLE_HEAD}
  AND pr.archived_at IS NULL AND can_manage_task_publication(p.project_id)`;

export async function countReviewQueue(ctx: PgContext, userId: string): Promise<number> {
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query(`SELECT count(*) AS total ${REVIEWABLE_PULLS}`);
    return Number(result.rows[0]!.total);
  });
}

// A page ends at the wait and row id of its last pull request; the next one starts strictly after that pair.
// The id part is the table's own rule for gauntlet_pulls.id, so every row can close a page.
const QUEUE_CURSOR = /^(\d{1,16})-([A-Za-z0-9][A-Za-z0-9._:-]{0,199})$/;

function queueStart(after: string | null | undefined): [number, string] | [null, null] {
  if (after === null || after === undefined) return [null, null];
  const [, passedAt, id] = QUEUE_CURSOR.exec(after) ?? [];
  if (!passedAt || !id) throw new DomainError('INVALID_INPUT', 'That page of the review queue is not available. Start again from the first page.', { argument: 'cursor' });
  return [Number(passedAt), id];
}

/**
 * Filter before the limit so a busy project never crowds another project out of its own view. The order is the
 * wait, then the row id, so pull requests that passed in the same millisecond keep one place across pages.
 */
export async function reviewQueuePage(
  ctx: PgContext,
  userId: string,
  { projectId, after }: { projectId?: string; after?: string | null } = {},
): Promise<ReviewQueuePage> {
  const [afterPassedAt, afterId] = queueStart(after);
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query(
      `SELECT p.id AS row_id, pr.slug, pr.name, p.task_id, t.title AS quest_title, p.pull_number, p.title, p.html_url, p.author_login,
              p.changed_lines, p.budget, COALESCE(p.passed_at, p.evaluated_at) AS passed_at,
              p.head_sha, p.publish_state,
              (SELECT jsonb_agg(jsonb_build_object('key', c->>'key', 'status', c->>'status') ORDER BY ord)
                 FROM jsonb_array_elements(p.checks) WITH ORDINALITY AS checks(c, ord)
                WHERE c->>'key' IN ('link','claim','fence','size','ci')
                  AND c->>'status' IN ('pass','fail','pending','skip','warn')) AS outcomes
         ${REVIEWABLE_PULLS}
          AND ($1::text IS NULL OR p.project_id = $1)
          AND ($2::bigint IS NULL OR (COALESCE(p.passed_at, p.evaluated_at), p.id) > ($2::bigint, $3::text))
        ORDER BY COALESCE(p.passed_at, p.evaluated_at), p.id
        LIMIT $4`,
      // One row more than a page tells whether another page follows.
      [projectId ?? null, afterPassedAt, afterId, REVIEW_QUEUE_PAGE_SIZE + 1],
    );
    const rows = (result.rows as Record<string, unknown>[]).slice(0, REVIEW_QUEUE_PAGE_SIZE);
    const last = rows.at(-1);
    const nextCursor = result.rows.length > REVIEW_QUEUE_PAGE_SIZE && last ? `${Number(last.passed_at)}-${String(last.row_id)}` : null;
    const items = rows.map((row) => ({
      projectSlug: String(row.slug),
      projectName: String(row.name),
      taskId: String(row.task_id),
      questTitle: String(row.quest_title),
      pullNumber: Number(row.pull_number),
      title: String(row.title),
      htmlUrl: String(row.html_url),
      authorLogin: (row.author_login as string | null) ?? null,
      changedLines: num(row.changed_lines),
      budget: num(row.budget),
      passedAt: Number(row.passed_at),
      evidence: {
        headSha: String(row.head_sha),
        publishState: row.publish_state as GauntletPullRecord['publishState'],
        checks: (row.outcomes as ReviewQueueItem['evidence']['checks'] | null) ?? [],
      },
    }));
    return { items, nextCursor };
  });
}

/** Read through a definer function that applies the public filter for every viewer. */
export async function claimedQuests(ctx: PgContext, userId: string): Promise<ClaimedQuest[]> {
  // Under the person's own row security: a quest they can no longer read is not listed.
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query(
      `SELECT t.id, t.title, t.status, (t.claim->>'claimedAt')::bigint AS claimed_at, p.slug, p.name
         FROM tasks t JOIN projects p ON p.id = t.project_id
        WHERE t.claim->>'userId' = $1 AND (t.supersession IS NULL OR t.supersession = 'null'::jsonb)
        ORDER BY (t.status IN ('DONE', 'CANCELLED')), (t.claim->>'claimedAt')::bigint DESC, t.id
        LIMIT 50`,
      [userId],
    );
    return result.rows.map((row: Record<string, unknown>) => ({
      taskId: String(row.id),
      title: String(row.title),
      status: String(row.status),
      claimedAt: Number(row.claimed_at),
      projectSlug: String(row.slug),
      projectName: String(row.name),
    }));
  });
}

export async function publicQuestRecords(ctx: PgContext, username: string): Promise<PublicQuestRecord[]> {
  return withActor(ctx.pool, null, async (tx) => {
    const result = await tx.query('SELECT * FROM public_quest_records($1)', [username]);
    return result.rows.map((row: Record<string, unknown>) => ({
      taskId: String(row.task_id),
      questTitle: String(row.quest_title),
      projectSlug: String(row.project_slug),
      projectName: String(row.project_name),
      pullNumber: Number(row.pull_number),
      htmlUrl: String(row.html_url),
      mergedAt: Number(row.merged_at),
      recordedAt: Number(row.recorded_at),
    }));
  });
}
