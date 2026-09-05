'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { findPollTaskPublication, publicationRefreshPaths } from '../../../../../lib/task-publication-web';
function proposalPath(slug: string, id: string) { return `/p/${slug}/proposals/${id}`; }
function isStaleError(error: unknown) { return isDomainError(error) && (error.code === 'INVALID_STATE' || error.code === 'INVALID_INPUT'); }
function refreshProposal(slug: string, id: string) { for (const path of [proposalPath(slug,id), `/p/${slug}/proposals`, `/p/${slug}`]) revalidatePath(path); }
export async function decideAction(formData: FormData) {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const proposalId = String(formData.get('proposalId'));
  const publication = await findPollTaskPublication(app, slug, proposalId, user.id);
  const rawOption = formData.get('approvedOptionKey');
  const approvedOptionKey = typeof rawOption === 'string' && rawOption.trim() ? rawOption.trim() : undefined;
  try {
    await loadOrNotFound(() => app.decideProposal(user.id, proposalId, formData.get('approved') === 'yes', approvedOptionKey));
  } catch (error) {
    if (isStaleError(error)) redirect(`${proposalPath(slug, proposalId)}?notice=changed`);
    throw error;
  }
  await saveApp(app);
  refreshProposal(slug, proposalId);
  if (publication) for (const path of publicationRefreshPaths(slug, publication)) revalidatePath(path);
}

