'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { currentActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { authReturnEntry, authReturnPath } from '../../../../../lib/auth-return';
import { loadOrNotFound } from '../../../../../lib/not-found';

export async function joinThreadAction(data: FormData): Promise<void> {
  const slug = String(data.get('slug')),
    threadId = String(data.get('threadId'));
  const destination = authReturnPath(`/p/${slug}/threads/${threadId}`);
  if (!destination) throw new Error('This thread destination is unavailable.');
  const user = await currentActor();
  if (!user) redirect(authReturnEntry('/auth/sign-in', destination));
  if (user.usernameClaimedAt === null) redirect(authReturnEntry('/auth/onboarding', destination));
  const app = await getApp();
  const thread = await loadOrNotFound(() =>
    app.readMessageThread(slug, threadId, user.id, { limit: 1 }),
  );
  if (!thread.viewerMembershipRole)
    await loadOrNotFound(() => app.joinCommunity(user.id, thread.project.id));
  await saveApp(app);
  revalidatePath(`/p/${slug}`, 'layout');
  revalidatePath('/app');
  redirect(destination);
}
