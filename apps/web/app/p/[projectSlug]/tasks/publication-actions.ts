'use server';

import { revalidatePath } from 'next/cache';
import { isDomainError } from '@multiplayer/domain';
import type { SubmitTaskPublicationInput, TaskPublication } from '@multiplayer/server';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { publicationRefreshPaths, publicationReviewMode, publicationWebAdapterIsDisabled, type PublicationActionResponse } from '../../../../lib/task-publication-web';

function failure(error: unknown): PublicationActionResponse {
  return { ok: false, error: isDomainError(error) ? error.message : 'The saved publication was not confirmed. Reload its status before trying again.' };
}
function refresh(slug: string, publication: TaskPublication) {
  for (const path of publicationRefreshPaths(slug, publication)) revalidatePath(path);
}

export async function submitTaskPublicationAction(slug: string, input: SubmitTaskPublicationInput): Promise<PublicationActionResponse> {
  const actor = await requireActor();
  const app = await getApp();
  try {
    const project = await app.getProjectBySlug(slug, actor.id);
    const publication = await app.submitTaskPublication(actor.id, project.id, input);
    await saveApp(app);
    refresh(slug, publication);
    return { ok: true, publication };
  } catch (error) { return failure(error); }
}

export async function getTaskPublicationAction(slug: string, publicationId: string): Promise<PublicationActionResponse> {
  const actor = await requireActor();
  const app = await getApp();
  try { return { ok: true, publication: await app.getTaskPublication(slug, publicationId, actor.id) }; }
  catch (error) { return failure(error); }
}

export async function reviewTaskPublicationAction(slug: string, publicationId: string): Promise<PublicationActionResponse> {
  const actor = await requireActor();
  const app = await getApp();
  try {
    // Scope the record before any operation; remote retries only requeue through the disabled adapter.
    const current = await app.getTaskPublication(slug, publicationId, actor.id);
    const mode = publicationReviewMode(app);
    if (mode === 'remote_codex') {
      if (current.review.status !== 'FAILED') return { ok: false, error: 'This review is not awaiting a retry. Reload saved status to see its current result and findings; the remote reviewer recovers stalled attempts.' };
      if (!publicationWebAdapterIsDisabled(app)) return { ok: false, error: 'The web review adapter must be disabled before queueing a remote retry. This saved review is unchanged.' };
      // The backend rechecks FAILED atomically under its write lock, closing the GET-to-requeue race.
      const publication = await app.reviewTaskPublication(actor.id, publicationId, 'FAILED');
      await saveApp(app);
      refresh(slug, publication);
      return { ok: true, publication };
    }
    if (mode === 'disabled') return { ok: false, error: 'Review is not activated yet. This submission remains saved and pending.' };
    const publication = await app.reviewTaskPublication(actor.id, publicationId);
    await saveApp(app);
    refresh(slug, publication);
    return { ok: true, publication };
  } catch (error) { return failure(error); }
}

export async function withdrawTaskPublicationAction(slug: string, publicationId: string, reason: string): Promise<PublicationActionResponse> {
  const actor = await requireActor();
  const app = await getApp();
  try {
    const publication = await app.withdrawTaskPublication(actor.id, slug, { publicationId, reason });
    await saveApp(app);
    refresh(slug, publication);
    return { ok: true, publication };
  } catch (error) { return failure(error); }
}
