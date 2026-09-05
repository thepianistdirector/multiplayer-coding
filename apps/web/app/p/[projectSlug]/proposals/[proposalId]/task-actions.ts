'use server';
import { redirect } from 'next/navigation';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import { canConvertProposalDecision, taskDraftFromProposalDecision } from '../../../../../lib/proposal-task';

export async function toTaskAction(formData: FormData) {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const proposalId = String(formData.get('proposalId'));
  const view = await loadOrNotFound(() => app.getScopedProposalView(slug, proposalId, user.id));
  if (view.publicationId || !canConvertProposalDecision(view.proposal, view.options)) {
    redirect(`/p/${slug}/proposals/${proposalId}?notice=changed`);
  }
  const task = await loadOrNotFoundAsync(() =>
    app.createTask(user.id, view.project.id, taskDraftFromProposalDecision(view.proposal, view.options)),
  );
  await saveApp(app);
  redirect(`/p/${slug}/tasks/${task.id}`);
}
