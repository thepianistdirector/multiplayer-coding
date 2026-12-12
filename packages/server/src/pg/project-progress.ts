import { DomainError, isDiscoverablePublicly } from '@multiplayer/domain';
import type {
  ProjectProgressBaseline,
  ConfirmProjectProgressBaselineResult,
  ProjectProgress,
  TaskProgressCounts,
  PublicationProgress,
  PublicProjectCard,
  ProjectActivity,
} from '../project-progress.js';
import { addTaskProgress, emptyPublicationProgress } from '../project-progress.js';
import { loadVisibleProjectBySlug, mapProject } from './authz.js';
import { mediaRow } from './project-media.js';
import { CANDIDATE, UNFINISHED } from './task-list-page.js';
import { withActor, withService, type PgContext, type PoolClient, type Pool } from './client.js';

/** One coherent snapshot for counts and separately bounded current task metadata. */
export async function withProgressSnapshot<T>(
  pool: Pool,
  viewerId: string | null,
  operation: (tx: PoolClient) => Promise<T>,
): Promise<T> {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await tx.query("SELECT set_config('app.user_id',$1,true)", [viewerId ?? '']);
    const result = await operation(tx);
    await tx.query('COMMIT');
    return result;
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    tx.release();
  }
}

/** The same actual provider-pass binding as published-plan reads. */
export const publishedProgressPredicate = `p.status = 'PUBLISHED' AND p.published_at IS NOT NULL
  AND p.review->>'status' = 'PASSED' AND p.review->'evidence'->>'kind' IN ('provider', 'maintainer_agent')
  AND p.review->>'scope' = 'TEXTUAL_PREPUBLICATION_REVIEW'
  AND p.review->>'requestId' = p.request->>'requestId'
  AND p.review->>'snapshotHash' = p.request->>'snapshotHash'
  AND p.request->'snapshot'->>'projectId' = p.project_id`;

/** Every quest in the published scope: the ones in each selected plan, plus the ones published in one
 * step, which have no plan. `$2` picks plans; when it is set, only their quests count.
 * Plans are expanded inside PostgreSQL. DISTINCT ON keeps a task repeated across
 * historical snapshots from counting twice.
 */
const currentTasks = `selected_publications AS MATERIALIZED (
  SELECT p.id,p.project_id,p.request FROM task_publications p
  WHERE p.project_id=$1 AND ${publishedProgressPredicate} AND ($2::text[] IS NULL OR p.id=ANY($2))
), frozen AS MATERIALIZED (
  SELECT p.id AS publication_id,p.project_id,d.item->>'taskId' AS task_id,d.ordinality,
    CASE WHEN p.request->'snapshot'->>'schemaVersion' IN ('2','3') THEN d.item->>'waveId' END AS wave_id
  FROM selected_publications p
  CROSS JOIN LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') WITH ORDINALITY d(item,ordinality)
), planned_tasks AS (
  SELECT DISTINCT ON(t.id) t.id,f.project_id,f.publication_id,f.wave_id,t.status,t.supersession
  FROM frozen f JOIN task_publication_entries e ON e.task_id=f.task_id AND e.project_id=f.project_id
    AND e.publication_id=f.publication_id AND e.state='PUBLISHED'
  JOIN tasks t ON t.id=e.task_id AND t.project_id=e.project_id
  ORDER BY t.id,f.ordinality
), current_tasks AS (
  SELECT id,project_id,publication_id,wave_id,status,supersession FROM planned_tasks
  UNION ALL
  SELECT t.id,e.project_id,NULL,NULL,t.status,t.supersession
  FROM task_publication_entries e JOIN tasks t ON t.id=e.task_id AND t.project_id=e.project_id
  WHERE $2::text[] IS NULL AND e.project_id=$1 AND e.publication_id IS NULL AND e.state='PUBLISHED'
)`;
const counts = `count(*) FILTER(WHERE status<>'CANCELLED' AND (supersession IS NULL OR supersession='null'::jsonb)) AS total,
 count(*) FILTER(WHERE status='DONE' AND (supersession IS NULL OR supersession='null'::jsonb)) AS done,
 count(*) FILTER(WHERE status IN ('CLAIMED','IN_PROGRESS','IN_REVIEW') AND (supersession IS NULL OR supersession='null'::jsonb)) AS active,
 count(*) FILTER(WHERE status='BLOCKED' AND (supersession IS NULL OR supersession='null'::jsonb)) AS blocked,
 count(*) FILTER(WHERE status='CANCELLED' OR (supersession IS NOT NULL AND supersession<>'null'::jsonb)) AS cancelled`;
function mapCounts(row: Record<string, unknown>): TaskProgressCounts {
  return {
    total: Number(row.total),
    done: Number(row.done),
    active: Number(row.active),
    blocked: Number(row.blocked),
    cancelled: Number(row.cancelled),
  };
}
/** One grouping query for a bounded header page (or selected task-page header). */
export async function loadPublicationProgress(
  tx: PoolClient,
  projectId: string,
  ids: string[],
): Promise<Map<string, PublicationProgress>> {
  const result = new Map<string, PublicationProgress>();
  if (!ids.length) return result;
  const rows = await tx.query(
    `WITH ${currentTasks} SELECT publication_id,wave_id,${counts}
    FROM current_tasks GROUP BY publication_id,wave_id`,
    [projectId, ids],
  );
  for (const row of rows.rows) {
    let plan = result.get(row.publication_id);
    if (!plan) {
      plan = emptyPublicationProgress();
      result.set(row.publication_id, plan);
    }
    const group = mapCounts(row);
    addTaskProgress(plan.progress, group);
    if (row.wave_id === null) plan.unassignedProgress = group;
    else plan.waves.set(row.wave_id, group);
  }
  return result;
}
export function getProjectProgress(
  ctx: PgContext,
  slug: string,
  viewerId: string | null,
): Promise<ProjectProgress> {
  return withProgressSnapshot(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    const rows = await tx.query(
      `WITH ${currentTasks}, groups AS (
      SELECT publication_id,wave_id,${counts} FROM current_tasks GROUP BY publication_id,wave_id
    ) SELECT COALESCE(sum(total),0) AS total,COALESCE(sum(done),0) AS done,
      COALESCE(sum(active),0) AS active,COALESCE(sum(blocked),0) AS blocked,COALESCE(sum(cancelled),0) AS cancelled,
      count(*) FILTER(WHERE wave_id IS NOT NULL AND total>0) AS wave_total,
      count(*) FILTER(WHERE wave_id IS NOT NULL AND total>0 AND done=total) AS wave_done FROM groups`,
      [project.id, null],
    );
    const row = rows.rows[0]!;
    const baseline = await tx.query(
      'SELECT project_id,task_count,wave_count,confirmed_at FROM project_progress_baselines WHERE project_id=$1',
      [project.id],
    );
    return {
      project,
      progress: mapCounts(row),
      waves: { total: Number(row.wave_total), done: Number(row.wave_done) },
      originalBaseline: baseline.rows[0] ? mapBaseline(baseline.rows[0]) : null,
    };
  });
}

/**
 * Resolve each visible plan's review and schema once, before expanding its tasks.
 * Only reviewed members and one-step publications count toward progress. Legacy
 * entries can still be claimable. A missing prerequisite must block a candidate.
 */
const cardCounts = `WITH work AS MATERIALIZED (
      SELECT t.id, t.project_id, t.status, t.supersession, e.state, e.publication_id,
             (${CANDIDATE}) AS candidate
        FROM tasks t JOIN task_publication_entries e ON e.task_id=t.id AND e.project_id=t.project_id
       WHERE t.project_id=ANY($1::text[]) AND e.state IN ('PUBLISHED','LEGACY_UNREVIEWED')
    ), plans AS MATERIALIZED (
      SELECT p.id, p.project_id, p.request->'snapshot'->'tasks' AS items,
             p.request->'snapshot'->>'schemaVersion' IN ('2','3') AS has_waves,
             (${publishedProgressPredicate}) AS reviewed
        FROM task_publications p
       WHERE p.id IN (SELECT publication_id FROM work) AND p.project_id=ANY($1::text[])
    ), frozen AS MATERIALIZED (
      SELECT p.id AS publication_id, p.project_id, d.item->>'taskId' AS task_id, d.ordinality,
             d.item->'dependsOnTaskIds' AS dependencies,
             CASE WHEN p.has_waves THEN d.item->>'waveId' END AS wave_id,
             p.reviewed
        FROM plans p
        CROSS JOIN LATERAL jsonb_array_elements(p.items) WITH ORDINALITY d(item,ordinality)
    ), waiting AS (
      SELECT r.publication_id, r.task_id
        FROM frozen r
        CROSS JOIN LATERAL jsonb_array_elements_text(r.dependencies) dep(id)
        LEFT JOIN work pt ON pt.id=dep.id AND pt.project_id=r.project_id
       WHERE ${UNFINISHED}
    ), ready AS (
      SELECT t.project_id, count(*) AS available FROM work t
       WHERE t.candidate AND NOT EXISTS (
         SELECT 1 FROM waiting w WHERE w.publication_id=t.publication_id AND w.task_id=t.id
       )
       GROUP BY t.project_id
    ), current_tasks AS (
      SELECT DISTINCT ON (t.id) t.id,t.project_id,t.publication_id,f.wave_id,t.status,t.supersession
        FROM work t LEFT JOIN frozen f ON f.publication_id=t.publication_id AND f.task_id=t.id AND f.project_id=t.project_id
       WHERE t.state='PUBLISHED' AND (t.publication_id IS NULL OR f.reviewed)
       ORDER BY t.id,f.ordinality
    ), groups AS (
      SELECT project_id,publication_id,wave_id,${counts} FROM current_tasks GROUP BY project_id,publication_id,wave_id
    ), progress AS (
      SELECT project_id,COALESCE(sum(total),0) AS total,COALESCE(sum(done),0) AS done,
        COALESCE(sum(active),0) AS active,COALESCE(sum(blocked),0) AS blocked,COALESCE(sum(cancelled),0) AS cancelled,
        count(*) FILTER(WHERE wave_id IS NOT NULL AND total>0) AS wave_total,
        count(*) FILTER(WHERE wave_id IS NOT NULL AND total>0 AND done=total) AS wave_done FROM groups GROUP BY project_id
    ) SELECT project_id, progress.total, progress.done, progress.active, progress.blocked, progress.cancelled,
        progress.wave_total, progress.wave_done, COALESCE(ready.available,0) AS available
      FROM progress FULL JOIN ready USING (project_id)`;

/**
 * Discovery cards share a bounded set of reads. Project visibility, progress, available work,
 * gallery and activity use the same anonymous snapshot, regardless of catalogue size.
 */
// One row per project: the newest dated event of any published quest. Row security hides what an
// anonymous reader may not see; the publication join keeps drafts out for every reader.
const latestActivity = `WITH pulls AS (
       -- When it first arrived: re-runs and edits rewrite updated_at.
       SELECT task_id, max(created_at) AS opened_at,
              max(COALESCE(passed_at, evaluated_at)) FILTER (
                WHERE status='PASSED' AND evaluated_sha=head_sha
              ) AS passed_at
         FROM gauntlet_pulls
        WHERE project_id=ANY($1::text[]) AND task_id IS NOT NULL AND pull_state='open' AND NOT draft
        GROUP BY task_id
     ), merges AS (
       SELECT * FROM unnest($2::text[], $3::bigint[]) AS m(task_id, merged_at)
     )
     SELECT DISTINCT ON (t.project_id) t.project_id, t.id AS task_id, t.title, event.kind, event.at
       FROM tasks t
       JOIN task_publication_entries e ON e.task_id=t.id AND e.state IN ('PUBLISHED','LEGACY_UNREVIEWED')
       LEFT JOIN pulls ON pulls.task_id=t.id
       LEFT JOIN merges ON merges.task_id=t.id
       CROSS JOIN LATERAL (VALUES
         ('added', t.created_at),
         ('claimed', (t.claim->>'claimedAt')::bigint),
         ('review', pulls.opened_at),
         ('passed', pulls.passed_at),
         ('merged', merges.merged_at),
         ('completed', (t.completion->>'markedAt')::bigint)
       ) AS event(kind, at)
      WHERE t.project_id=ANY($1::text[]) AND t.status<>'CANCELLED' AND event.at IS NOT NULL
      ORDER BY t.project_id, event.at DESC, t.id, (event.kind='passed') DESC, event.kind`;

/**
 * When each quest's pull request merged. Only the service role reads quest_records; a person's public
 * record already shows these dates, and `latestActivity` uses only those of quests a visitor can see.
 */
function mergeTimes(ctx: PgContext, projectIds: string[]) {
  return withService(ctx.servicePool, null, async (tx) => {
    const result = await tx.query<{ task_id: string; at: string }>(
      'SELECT task_id, max(merged_at) AS at FROM quest_records WHERE project_id=ANY($1::text[]) GROUP BY task_id',
      [projectIds],
    );
    return result.rows;
  });
}

export async function listPublicProjectCards(ctx: PgContext, projectIds: string[]): Promise<PublicProjectCard[]> {
  const requested = [...new Set(projectIds)];
  if (!requested.length) return [];
  const merges = await mergeTimes(ctx, requested);
  return withProgressSnapshot(ctx.pool, null, async (tx) => {
    const loaded = await tx.query(
      `SELECT * FROM projects WHERE id=ANY($1::text[]) AND visibility='PUBLIC' AND status<>'DRAFT'`,
      [requested],
    );
    const projects = (loaded.rows as Record<string, unknown>[]).map(mapProject).filter(isDiscoverablePublicly);
    if (!projects.length) return [];
    const ids = projects.map((project) => project.id);
    const grouped = await tx.query(cardCounts, [ids]);
    const baselines = await tx.query(
      'SELECT project_id,task_count,wave_count,confirmed_at FROM project_progress_baselines WHERE project_id=ANY($1::text[])',
      [ids],
    );
    const covers = await tx.query(
      `SELECT id, project_id, content_type, byte_size, alt_text, caption, is_reference, position, created_at, expires_at
       FROM project_media WHERE project_id=ANY($1::text[]) AND position=0`,
      [ids],
    );
    const activity = await tx.query(latestActivity, [ids, merges.map((row) => row.task_id), merges.map((row) => row.at)]);
    const progressBy = new Map((grouped.rows as Record<string, unknown>[]).map((row) => [String(row.project_id), row]));
    const baselineBy = new Map((baselines.rows as Record<string, unknown>[]).map((row) => [String(row.project_id), row]));
    const coverBy = new Map((covers.rows as Record<string, unknown>[]).map((row) => [String(row.project_id), row]));
    const activityBy = new Map((activity.rows as Record<string, unknown>[]).map((row) => [String(row.project_id), row]));
    const empty = { total: 0, done: 0, active: 0, blocked: 0, cancelled: 0, wave_total: 0, wave_done: 0 };
    const byId = new Map(projects.map((project) => [project.id, project]));
    return requested.flatMap((id) => {
      const project = byId.get(id);
      if (!project) return [];
      const row = progressBy.get(id) ?? empty;
      const baseline = baselineBy.get(id);
      const cover = coverBy.get(id);
      const latest = activityBy.get(id);
      return [{
        available: Number(progressBy.get(id)?.available ?? 0),
        progress: {
          project,
          progress: mapCounts(row),
          waves: { total: Number(row.wave_total), done: Number(row.wave_done) },
          originalBaseline: baseline ? mapBaseline(baseline) : null,
        },
        cover: cover ? mediaRow(cover) : null,
        activity: latest
          ? { kind: latest.kind as ProjectActivity['kind'], taskId: String(latest.task_id), questTitle: String(latest.title), at: Number(latest.at) }
          : null,
      }];
    });
  });
}

function mapBaseline(row: Record<string, unknown>): ProjectProgressBaseline {
  return {
    projectId: String(row.project_id),
    taskCount: Number(row.task_count),
    waveCount: Number(row.wave_count),
    confirmedAt: Number(row.confirmed_at),
  };
}
export async function confirmProjectProgressBaseline(
  ctx: PgContext,
  actorId: string,
  slug: string,
): Promise<ConfirmProjectProgressBaselineResult> {
  try {
    return await withActor(ctx.pool, actorId, async (tx) => {
      const result = await tx.query(
        'SELECT project_id,task_count,wave_count,confirmed_at,created FROM confirm_project_progress_baseline($1)',
        [slug],
      );
      const row = result.rows[0]!;
      return { baseline: mapBaseline(row), created: row.created === true };
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'P0002') throw new DomainError('NOT_FOUND', 'Published project scope not found');
    if (code === '42501')
      throw new DomainError('FORBIDDEN', 'Missing project.configure capability');
    if (code === 'P0001')
      throw new DomainError(
        'INVALID_STATE',
        'Publish at least one current task before confirming the original baseline',
      );
    throw error;
  }
}
