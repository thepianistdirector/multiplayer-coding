import { waveDates, type WaveDates } from '../wave-dates.js';
import { loadPublicationProgress, publishedProgressPredicate, withProgressSnapshot } from './project-progress.js';
import { emptyPublicationProgress, emptyTaskProgress, progressTaskStatus, type PublicationProgress } from '../project-progress.js';
import { DomainError, hashTaskRevision } from '@multiplayer/domain';
import {
  publishedTaskPageSize,
  wantedFrozenTaskIds,
  type PublishedPlanReadDisplay,
  type FrozenTaskReference,
  publishedTaskPosition,
  publishedTaskNavigation,
  type PublishedTaskPlanHeader,
  type PublishedTaskPlanHeaderPage,
  type PublishedTaskPlanTaskRequest,
  type PublishedTaskPlanTaskPage,
  decodePlanCursor,
  planPageLimit,
  publishedPlanPage,
  type PublishedTaskPlanRequest,
  type PublishedTaskPlanPage,
} from '../task-publication-plans.js';
import { loadVisibleProjectBySlug } from './authz.js';
import { withActor, type PgContext } from './client.js';
import { mapPublication } from './task-publications.js';

export function listPublishedTaskPlans(
  ctx: PgContext,
  slug: string,
  viewerId: string | null,
  input: PublishedTaskPlanRequest = {},
): Promise<PublishedTaskPlanPage> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    const limit = planPageLimit(input);
    const cursor = decodePlanCursor(project.id, limit, input.cursor);
    // Same bound actual-pass predicate as publicationHasProviderPass, plus completed publication.
    // Existing publication SELECT scope still governs every row.
    const rows = await tx.query(
      `SELECT * FROM task_publications
      WHERE project_id = $1 AND status = 'PUBLISHED' AND published_at IS NOT NULL
        AND review->>'status' = 'PASSED' AND review->'evidence'->>'kind' IN ('provider', 'maintainer_agent')
        AND review->>'scope' = 'TEXTUAL_PREPUBLICATION_REVIEW'
        AND review->>'requestId' = request->>'requestId'
        AND review->>'snapshotHash' = request->>'snapshotHash'
        ${cursor ? 'AND (published_at, id COLLATE "C") < ($2::bigint, $3::text COLLATE "C")' : ''}
      ORDER BY published_at DESC, id COLLATE "C" DESC LIMIT $${cursor ? 4 : 2}`,
      [project.id, ...(cursor ? [cursor.publishedAt, cursor.id] : []), limit + 1],
    );
    return publishedPlanPage(
      project.id,
      limit,
      rows.rows.map((row) => mapPublication(row as Record<string, unknown>)),
      Boolean(input.cursor && !cursor),
    );
  });
}

// Keep the same actual-pass binding as the full getter. These queries never select request/review documents.
const publishedPredicate = `p.status = 'PUBLISHED' AND p.published_at IS NOT NULL
  AND p.review->>'status' = 'PASSED' AND p.review->'evidence'->>'kind' IN ('provider', 'maintainer_agent')
  AND p.review->>'scope' = 'TEXTUAL_PREPUBLICATION_REVIEW'
  AND p.review->>'requestId' = p.request->>'requestId'
  AND p.review->>'snapshotHash' = p.request->>'snapshotHash'`;
const headerColumns = `p.id, p.project_id, p.proposal_id, p.option_key, p.published_at,
  p.request->'snapshot'->'approval'->>'title' AS title,
  (p.request->'snapshot'->>'schemaVersion')::int AS schema_version,
  jsonb_array_length(p.request->'snapshot'->'tasks') AS task_count,
  CASE WHEN p.request->'snapshot'->>'schemaVersion' IN ('2','3') THEN p.request->'snapshot'->'waves' ELSE '[]'::jsonb END AS waves`;
// Field-pick review findings inside PostgreSQL; never transfer the full review/evidence.
const displayColumns = `p.request->>'snapshotHash' AS snapshot_hash,
  p.review->>'summary' AS review_summary, p.review->'limitations' AS review_limitations,
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'taskId', f.item->'taskId', 'severity', f.item->'severity', 'detail', f.item->'detail'
  ) ORDER BY f.ordinality)
  FROM jsonb_array_elements(p.review->'findings') WITH ORDINALITY AS f(item, ordinality)), '[]'::jsonb) AS review_findings,
  CASE WHEN p.review->'evidence'->>'kind' = 'maintainer_agent' THEN p.review->'evidence'->>'model' END AS review_self_model`;
function mapDisplay(row: Record<string, unknown>): PublishedPlanReadDisplay {
  return {
    snapshotHash: String(row.snapshot_hash),
    review: {
      summary: String(row.review_summary),
      limitations: row.review_limitations as string[],
      findings: row.review_findings as PublishedPlanReadDisplay['review']['findings'],
      selfReviewModel: row.review_self_model == null ? null : String(row.review_self_model),
    },
  };
}
function mapHeader(row: Record<string, unknown>, progress: PublicationProgress = emptyPublicationProgress()): PublishedTaskPlanHeader {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    proposalId: String(row.proposal_id),
    optionKey: String(row.option_key),
    publishedAt: Number(row.published_at),
    title: String(row.title),
    schemaVersion: Number(row.schema_version) as PublishedTaskPlanHeader['schemaVersion'],
    taskCount: Number(row.task_count),
    progress: progress.progress,
    unassignedProgress: progress.unassignedProgress,
    waves: (row.waves as ({ id:string;name:string } & WaveDates)[]).map(wave => ({ id: wave.id, name: wave.name, ...waveDates(wave), progress: progress.waves.get(wave.id) ?? emptyTaskProgress() })),
  };
}
export function listPublishedTaskPlanHeaders(
  ctx: PgContext,
  slug: string,
  viewerId: string | null,
  input: PublishedTaskPlanRequest = {},
): Promise<PublishedTaskPlanHeaderPage> {
  return withProgressSnapshot(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    const limit = planPageLimit(input),
      cursor = decodePlanCursor(project.id, limit, input.cursor);
    const rows = await tx.query(
      `SELECT ${headerColumns} FROM task_publications p
      WHERE p.project_id = $1 AND ${publishedPredicate}
      ${cursor ? 'AND (p.published_at, p.id COLLATE "C") < ($2::bigint, $3::text COLLATE "C")' : ''}
      ORDER BY p.published_at DESC, p.id COLLATE "C" DESC LIMIT $${cursor ? 4 : 2}`,
      [project.id, ...(cursor ? [cursor.publishedAt, cursor.id] : []), limit + 1],
    );
    const progress = await loadPublicationProgress(tx,project.id,rows.rows.map(row => String(row.id)));
    const selected = rows.rows.map((row) => mapHeader(row as Record<string, unknown>,progress.get(String(row.id))));
    const plans = selected.slice(0, limit),
      last = plans.at(-1);
    return {
      plans,
      nextCursor:
        selected.length > limit && last
          ? Buffer.from(
              JSON.stringify({
                v: 1,
                projectId: project.id,
                limit,
                publishedAt: last.publishedAt,
                id: last.id,
              }),
            ).toString('base64url')
          : null,
      reset: Boolean(input.cursor && !cursor),
    };
  });
}
export function getPublishedTaskPlanTaskPage(
  ctx: PgContext,
  slug: string,
  publicationId: string,
  viewerId: string | null,
  input: PublishedTaskPlanTaskRequest = {},
): Promise<PublishedTaskPlanTaskPage> {
  return withProgressSnapshot(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    const header = await tx.query(
      `SELECT ${headerColumns}, ${displayColumns} FROM task_publications p WHERE p.project_id = $1 AND p.id = $2 AND ${publishedPredicate}`,
      [project.id, publicationId],
    );
    if (!header.rows[0]) throw new DomainError('NOT_FOUND', 'Task publication not found');
    const progress = await loadPublicationProgress(tx,project.id,[publicationId]);
    const plan = mapHeader(header.rows[0] as Record<string, unknown>,progress.get(publicationId)),
      size = publishedTaskPageSize(input);
    const position = publishedTaskPosition(
        project.id,
        publicationId,
        size,
        plan.taskCount,
        input.cursor,
      ),
      start = position ?? 0;
    const result = await tx.query(
      `SELECT d.ordinality AS position, d.item AS task
      FROM task_publications p
      CROSS JOIN LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') WITH ORDINALITY AS d(item, ordinality)
      WHERE p.project_id = $1 AND p.id = $2 AND ${publishedPredicate} AND d.ordinality > $3
      ORDER BY d.ordinality LIMIT $4`,
      [project.id, publicationId, start, size + 1],
    );
    const tasks = result.rows.slice(0, size).map((row) => ({
      position: Number(row.position),
      task: row.task as PublishedTaskPlanTaskPage['tasks'][number]['task'],
    }));
    const display = mapDisplay(header.rows[0] as Record<string, unknown>);
    // Only returned frozen task IDs can produce live status metadata. Canonical
    // entry + actual published binding excludes historical/unavailable relations.
    const live = tasks.length ? await tx.query(`SELECT t.id,t.status,t.title,t.revision_hash,t.supersession
      FROM tasks t JOIN task_publication_entries e ON e.task_id=t.id AND e.project_id=t.project_id
      JOIN task_publications p ON p.id=e.publication_id AND p.project_id=e.project_id
      WHERE t.project_id=$1 AND p.id=$2 AND e.state='PUBLISHED' AND ${publishedProgressPredicate}
        AND t.id=ANY($3::text[])`,[project.id,publicationId,tasks.map(({task}) => task.taskId)]) : null;
    const current = new Map(live?.rows.map(row => [String(row.id),row]) ?? []);
    const wanted = wantedFrozenTaskIds(tasks, display);
    const references: FrozenTaskReference[] = [];
    if (wanted.length) {
      const referenced = await tx.query(
        `SELECT d.item->>'taskId' AS task_id, d.item->'fields'->>'title' AS title, d.ordinality AS position
        FROM task_publications p
        CROSS JOIN LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') WITH ORDINALITY AS d(item, ordinality)
        WHERE p.project_id = $1 AND p.id = $2 AND ${publishedPredicate} AND d.item->>'taskId' = ANY($3::text[])
        ORDER BY d.ordinality LIMIT $4`,
        [project.id, publicationId, wanted, wanted.length],
      );
      for (const row of referenced.rows)
        references.push({
          taskId: String(row.task_id),
          title: String(row.title),
          position: Number(row.position),
        });
    }
    return {
      currentTasks: await Promise.all(tasks.map(async ({ task }) => {
        const row = current.get(task.taskId);
        return {
          taskId: task.taskId,
          status: row ? progressTaskStatus(row.status) : null,
          editedTitle: row && String(row.revision_hash) !== (await hashTaskRevision(task.fields)) ? String(row.title) : null,
          movedTo: row?.supersession && row.supersession.kind !== 'closed'
            ? { proposalId: String(row.supersession.replacementProposalId), title: String(row.supersession.replacementPlanTitle) }
            : null,
        };
      })),
      plan,
      display,
      references,
      tasks,
      page: publishedTaskNavigation(
        plan,
        size,
        start + tasks.length,
        result.rows.length > size,
        Boolean(input.cursor && position === null),
      ),
    };
  });
}
