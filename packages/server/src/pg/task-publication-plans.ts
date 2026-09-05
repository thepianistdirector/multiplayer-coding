import { decodePlanCursor, planPageLimit, publishedPlanPage, type PublishedTaskPlanRequest, type PublishedTaskPlanPage } from '../task-publication-plans.js';
import { loadVisibleProjectBySlug } from './authz.js';
import { withActor, type PgContext } from './client.js';
import { mapPublication } from './task-publications.js';

export function listPublishedTaskPlans(ctx: PgContext, slug: string, viewerId: string | null, input: PublishedTaskPlanRequest = {}): Promise<PublishedTaskPlanPage> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewerId);
    const limit = planPageLimit(input);
    const cursor = decodePlanCursor(project.id, limit, input.cursor);
    // Same bound actual-pass predicate as publicationHasProviderPass, plus completed publication.
    // Existing publication SELECT scope still governs every row.
    const rows = await tx.query(`SELECT * FROM task_publications
      WHERE project_id = $1 AND status = 'PUBLISHED' AND published_at IS NOT NULL
        AND review->>'status' = 'PASSED' AND review->'evidence'->>'kind' = 'provider'
        AND review->>'scope' = 'TEXTUAL_PREPUBLICATION_REVIEW'
        AND review->>'requestId' = request->>'requestId'
        AND review->>'snapshotHash' = request->>'snapshotHash'
        ${cursor ? 'AND (published_at, id COLLATE "C") < ($2::bigint, $3::text COLLATE "C")' : ''}
      ORDER BY published_at DESC, id COLLATE "C" DESC LIMIT $${cursor ? 4 : 2}`,
    [project.id, ...(cursor ? [cursor.publishedAt, cursor.id] : []), limit + 1]);
    return publishedPlanPage(project.id, limit, rows.rows.map((row) => mapPublication(row as Record<string, unknown>)), Boolean(input.cursor && !cursor));
  });
}
