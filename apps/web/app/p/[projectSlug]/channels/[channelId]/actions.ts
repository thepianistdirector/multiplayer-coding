'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { currentActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { authReturnEntry, conversationReturnPath } from '../../../../../lib/auth-return';
import { loadOrNotFound } from '../../../../../lib/not-found';

export async function joinConversationAction(data: FormData): Promise<void> {
  const slug = String(data.get('slug'));
  const channelId = String(data.get('channelId'));
  const destination = conversationReturnPath(`/p/${slug}/channels/${channelId}`);
  if (!destination) throw new Error('The conversation destination could not be read. Reload and try again.');
  const user = await currentActor();
  if (!user) redirect(authReturnEntry('/auth/sign-in', destination));
  if (user.usernameClaimedAt === null) redirect(authReturnEntry('/auth/onboarding', destination));
  const app = await getApp();
  const { project } = await loadOrNotFound(() => app.getScopedChannelMetadata(slug, channelId, user.id));
  await loadOrNotFound(() => app.getPublicProject(project.slug, user.id));
  const { members } = await loadOrNotFound(() => app.loadProjectWorkspace(project.slug, user.id));
  if (members.some((member) => member.userId === user.id)) redirect(destination);
  await loadOrNotFound(() => app.joinCommunity(user.id, project.id));
  await saveApp(app);
  revalidatePath(`/projects/${project.slug}`);
  revalidatePath(`/p/${project.slug}`, 'layout');
  revalidatePath('/app');
  redirect(destination);
}
