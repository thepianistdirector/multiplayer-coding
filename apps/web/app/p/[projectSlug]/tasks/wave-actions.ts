'use server';

import { revalidatePath } from 'next/cache';
import { isDomainError } from '@multiplayer/domain';
import type {
  SaveTaskPublicationDraftInput,
  SubmitTaskPublicationDraftInput,
  TaskPublication,
  TaskPublicationDraft,
} from '@multiplayer/server';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import type { TaskDraftRead, TaskDraftResponse } from '../../../../lib/task-publication-draft-web';
import { publicationRefreshPaths } from '../../../../lib/task-publication-web';

function failure(error: unknown): { ok: false; error: string } {
  return {
    ok: false,
    error: isDomainError(error)
      ? error.message
      : 'The server did not confirm this operation. Your local plan is retained. Reload the saved plan before trying again.',
  };
}
export async function getTaskPlanAction(
  slug: string,
  proposalId: string,
): Promise<TaskDraftResponse<TaskDraftRead>> {
  const actor = await requireActor(),
    app = await getApp();
  try {
    // Status first, like the page loader: once it reads past discussion, the draft read
    // includes any plan saved before voting opened, so "no plan was saved" is true.
    const view = await app.getScopedProposalView(slug, proposalId, actor.id);
    const draft = await app.getTaskPublicationDraft(slug, proposalId, actor.id);
    const publication = view.publicationId
      ? await app.getTaskPublication(slug, view.publicationId, actor.id)
      : null;
    return { ok: true, value: { draft, publication, pollStatus: view.proposal.status } };
  } catch (error) {
    return failure(error);
  }
}
export async function saveTaskPlanAction(
  slug: string,
  input: SaveTaskPublicationDraftInput,
): Promise<TaskDraftResponse<TaskPublicationDraft>> {
  const actor = await requireActor(),
    app = await getApp();
  try {
    const project = await app.getProjectBySlug(slug, actor.id);
    const draft = await app.saveTaskPublicationDraft(actor.id, project.id, input);
    await saveApp(app);
    revalidatePath(`/p/${slug}/proposals/${input.proposalId}/tasks`);
    return { ok: true, value: draft };
  } catch (error) {
    return failure(error);
  }
}
export async function submitTaskPlanAction(
  slug: string,
  input: SubmitTaskPublicationDraftInput,
): Promise<TaskDraftResponse<TaskPublication>> {
  const actor = await requireActor(),
    app = await getApp();
  try {
    const project = await app.getProjectBySlug(slug, actor.id);
    const publication = await app.submitTaskPublicationDraft(actor.id, project.id, input);
    await saveApp(app);
    for (const path of [
      ...publicationRefreshPaths(slug, publication),
      `/p/${slug}/proposals/${input.proposalId}/tasks`,
      `/projects/${slug}/roadmap`,
    ])
      revalidatePath(path);
    return { ok: true, value: publication };
  } catch (error) {
    return failure(error);
  }
}
