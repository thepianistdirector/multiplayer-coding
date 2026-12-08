import { DomainError } from '@multiplayer/domain';
import {
  maintainerReviewBrief,
  maintainerReviewResult,
  parseMaintainerReviewModel,
  requireIntactPublicationRequest,
  requireMaintainerReviewOpen,
  type MaintainerReviewBrief,
  type SubmitMaintainerReviewInput,
} from '../task-publication-maintainer-review.js';
import type { TaskPublication, TaskPublicationReviewRecovery } from '../task-publication-types.js';
import { publicationHasProviderPass, taskReviewRecovery } from '../task-publications.js';
import { loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import { withActor, type PgContext, type PoolClient } from './client.js';
import { loadPublication } from './task-publications.js';

function reviewWindow(ctx: PgContext) {
  const recovery = taskReviewRecovery(
    (ctx.adapters as { taskPublicationReviewRecovery?: TaskPublicationReviewRecovery }).taskPublicationReviewRecovery,
  );
  return { at: recovery.clock(), windowMs: recovery.timeoutMs + recovery.graceMs };
}

/** The publication of this slug's project, with the caller's current task.create capability. */
async function scopedPublication(tx: PoolClient, actorId: string, slug: string, publicationId: string, lock: boolean): Promise<TaskPublication> {
  const project = await loadVisibleProjectBySlug(tx, slug, actorId);
  await requireCapPg(tx, actorId, project.id, 'task.create');
  const record = await loadPublication(tx, publicationId, lock);
  if (record.projectId !== project.id) throw new DomainError('NOT_FOUND', 'Task publication not found');
  return record;
}

export async function getMaintainerReviewBrief(ctx: PgContext, actorId: string, slug: string, publicationId: string): Promise<MaintainerReviewBrief> {
  return withActor(ctx.pool, actorId, async (tx) => {
    const record = await scopedPublication(tx, actorId, slug, publicationId, false);
    const { at, windowMs } = reviewWindow(ctx);
    requireMaintainerReviewOpen(record, actorId, at, windowMs);
    await requireIntactPublicationRequest(record);
    return maintainerReviewBrief(record);
  });
}

export async function submitMaintainerReview(
  ctx: PgContext,
  actorId: string,
  slug: string,
  publicationId: string,
  input: SubmitMaintainerReviewInput,
): Promise<TaskPublication> {
  const model = parseMaintainerReviewModel(input.model);
  return withActor(ctx.pool, actorId, async (tx) => {
    const record = await scopedPublication(tx, actorId, slug, publicationId, true);
    const { at, windowMs } = reviewWindow(ctx);
    requireMaintainerReviewOpen(record, actorId, at, windowMs);
    await requireIntactPublicationRequest(record);
    record.review = maintainerReviewResult(record, actorId, model, input.output, at);
    record.reviewAttempt = null;
    record.status = publicationHasProviderPass(record) ? 'REVIEWED' : 'SUBMITTED';
    // Clearing review_attempt makes any paid attempt still in flight fail its attempt-id check on completion.
    await tx.query('UPDATE task_publications SET review = $2::jsonb, review_attempt = NULL, status = $3 WHERE id = $1', [
      record.id,
      JSON.stringify(record.review),
      record.status,
    ]);
    if (record.status === 'REVIEWED')
      await tx.query('UPDATE task_publication_entries SET poll_visible = true WHERE publication_id = $1', [record.id]);
    return record;
  });
}
