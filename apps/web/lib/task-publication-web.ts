import { hasProviderPassedTaskPublicationReview } from '@multiplayer/server';
import type { AppContract, TaskPublication, TaskPublicationSummary } from '@multiplayer/server';

export type PublicationActionResponse = { ok: true; publication: TaskPublication } | { ok: false; error: string };
export type PublicationReviewMode = 'manual' | 'remote_codex' | 'disabled';

export function publicationReviewMode(app: AppContract, env: NodeJS.Dict<string> = process.env): PublicationReviewMode {
  if (env.TANDUNA_TASK_REVIEW_MODE === 'disabled') return 'disabled';
  // Tanduna production uses the owner-authorized remote five-minute Codex service.
  // This controls delivery UI only; publication still requires persisted actual review evidence.
  if (env.TANDUNA_TASK_REVIEW_MODE === 'remote_codex') return 'remote_codex';
  const configured = app as AppContract & { adapters?: { taskPublicationReview?: { mode: string } } };
  const mode = configured.adapters?.taskPublicationReview?.mode;
  return mode === 'responses' || mode === 'anthropic' ? 'manual' : 'disabled';
}

export function publicationWebAdapterIsDisabled(app: AppContract): boolean {
  const configured = app as AppContract & { adapters?: { taskPublicationReview?: { mode: string } } };
  return (configured.adapters?.taskPublicationReview?.mode ?? 'disabled') === 'disabled';
}

/** A plan freezes its quests. A quest published on its own stays editable until someone claims it. */
export function taskPublicationFrozen(publication?: TaskPublicationSummary, claimed = false): boolean {
  return Boolean(publication?.publicationId || publication?.state === 'SUBMITTED' || (publication?.state === 'PUBLISHED' && claimed));
}

/** Use scoped public contract reads; never inspect persistence internals from a page. */
export async function findPollTaskPublication(app: AppContract, slug: string, proposalId: string, viewerId: string): Promise<TaskPublication | null> {
  const view = await app.getScopedProposalView(slug, proposalId, viewerId);
  return view.publicationId ? app.getTaskPublication(slug, view.publicationId, viewerId) : null;
}

export function publicationRefreshPaths(slug: string, publication: TaskPublication): string[] {
  return [...new Set([
    `/p/${slug}`, `/p/${slug}/tasks`, `/p/${slug}/proposals`, `/p/${slug}/proposals/${publication.proposalId}`,
    `/projects/${slug}`,
    ...publication.request.snapshot.tasks.flatMap((task) => [
      `/p/${slug}/tasks/${task.taskId}`, `/p/${slug}/tasks/${task.taskId}/edit`,
      `/p/${slug}/tasks/${task.taskId}/brief`, `/projects/${slug}/tasks/${task.taskId}`,
    ]),
  ])];
}

/** Display gate only; opening voting still rechecks the saved snapshot on the server. */
export function publicationAllowsVoting(publication: TaskPublication | null): boolean {
  return publication === null || (publication.review.status === 'PASSED' && hasProviderPassedTaskPublicationReview(publication.request, publication.review));
}
