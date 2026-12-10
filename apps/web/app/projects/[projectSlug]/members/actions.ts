'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { clearPublicReadCache } from '../../../../lib/public-read-cache';

export async function setCoMaintainerAction(formData: FormData): Promise<void> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const maintainer = formData.get('maintainer') === 'true';
  const path = `/projects/${slug}/members`;
  try {
    if (maintainer) await app.addCoMaintainer(user.id, slug, String(formData.get('username') ?? ''));
    else await app.removeCoMaintainer(user.id, slug, String(formData.get('userId') ?? ''));
  } catch (error) {
    if (isDomainError(error) && error.code === 'NOT_FOUND') redirect(`${path}?notice=no-user`);
    if (isDomainError(error) && error.code === 'INVALID_STATE') redirect(`${path}?notice=refused`);
    throw error;
  }
  revalidatePath(path);
  revalidatePath(`/projects/${slug}`);
  clearPublicReadCache();
  redirect(`${path}?notice=${maintainer ? 'added' : 'removed'}`);
}
