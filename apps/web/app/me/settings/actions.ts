'use server';

import { revalidatePath } from 'next/cache';
import { PROFILE_DETAILS_LIMITS } from '@multiplayer/server';
import { requireActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import {
  PROFILE_RELOAD_FAILED,
  PROFILE_SETTINGS_PATH,
  fromPublicProfile,
  publicProfilePath,
  runProfileSave,
  type ProfileActionState,
  type ProfileReadState,
} from '../../../lib/profile-form';
import { getPublicProfile } from '../../../lib/scoped';

/**
 * Saves exactly the dirty fields of the signed-in person's profile. The actor comes
 * from the session, never from the form. The result is returned as state, never
 * thrown, so the client keeps every typed value and can offer a reload or retry.
 * `saved` is returned only with the persisted public projection the server handed back.
 */
export async function saveProfileAction(_previous: ProfileActionState, formData: FormData): Promise<ProfileActionState> {
  const user = await requireActor(PROFILE_SETTINGS_PATH);
  const app = await getApp();
  const result = await runProfileSave(app, user.id, formData, PROFILE_DETAILS_LIMITS);
  if (result.status === 'saved') {
    revalidatePath(PROFILE_SETTINGS_PATH);
    revalidatePath(publicProfilePath(user.username));
  }
  return result;
}

/** A fresh read of the saved profile, for comparing a kept draft after an unconfirmed or refused save. */
export async function readProfileAction(): Promise<ProfileReadState> {
  const user = await requireActor(PROFILE_SETTINGS_PATH);
  const app = await getApp();
  try {
    return { status: 'loaded', profile: fromPublicProfile(await getPublicProfile(app, user.username)) };
  } catch {
    return { status: 'failed', message: PROFILE_RELOAD_FAILED };
  }
}
