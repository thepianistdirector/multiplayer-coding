import { normalizeTaskReviewMessageQuery, taskReviewMessagePage, type TaskReviewMessageQuery, type TaskReviewMessagePage, type TaskReviewMessageRecord } from '../task-review-messages.js';
import { withActor, type PgContext } from './client.js';
import { asEpoch } from './authz.js';

/** One bounded query under the ordinary actor; existing publication visibility remains authoritative. */
export async function listTaskReviewMessages(ctx: PgContext, userId: string, query: TaskReviewMessageQuery = {}): Promise<TaskReviewMessagePage> {
  const { limit, cursor } = normalizeTaskReviewMessageQuery(query);
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query(`SELECT publication.id, publication.proposal_id, publication.created_at, publication.review, publication.review_attempt,
        jsonb_build_object('requestId', publication.request->>'requestId', 'snapshotHash', publication.request->>'snapshotHash',
          'snapshot', jsonb_build_object('approval', jsonb_build_object('title', publication.request->'snapshot'->'approval'->>'title'))) AS message_request,
        project.slug AS project_slug, project.name AS project_name
      FROM task_publications publication JOIN projects project ON project.id = publication.project_id
      WHERE publication.created_by = $1 AND project.visibility = 'PUBLIC'
        AND can_manage_task_publication(project.id)
        AND publication.review->>'status' IN ('CHANGES_REQUESTED', 'FAILED') AND publication.status <> 'WITHDRAWN'
        ${cursor ? 'AND (publication.created_at, publication.id COLLATE "C") < ($3::bigint, $4::text COLLATE "C")' : ''}
      ORDER BY publication.created_at DESC, publication.id COLLATE "C" DESC LIMIT $2`,
    [userId, limit + 1, ...(cursor ? [cursor.createdAt, cursor.id] : [])]);
    return taskReviewMessagePage(result.rows.map((row: Record<string, unknown>) => ({
      record: { id: String(row.id), proposalId: String(row.proposal_id), createdAt: asEpoch(row.created_at),
        review: row.review as TaskReviewMessageRecord['review'], reviewAttempt: (row.review_attempt ?? null) as TaskReviewMessageRecord['reviewAttempt'],
        request: row.message_request as TaskReviewMessageRecord['request'] }, project: { slug: String(row.project_slug), name: String(row.project_name) },
    })), limit);
  });
}
