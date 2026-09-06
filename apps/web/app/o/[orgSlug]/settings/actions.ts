'use server';

import { revalidatePath } from 'next/cache';
import { ORGANIZATION_DETAILS_LIMITS } from '@multiplayer/server';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import {
  ORGANIZATION_MESSAGES,
  ORGANIZATION_RELOAD_FAILED,
  confirmOrganizationResponse,
  organizationPath,
  organizationSettingsPath,
  readOrganizationSubmission,
  runOrganizationSave,
  transportRejection,
  type OrganizationActionState,
  type OrganizationReadState,
} from '../../../../lib/organization-settings-form';

/**
 * Saves exactly the dirty fields of one organization. The actor comes from the
 * session, never from the form; the server decides whether that actor is the
 * owner. The result is returned as state, never thrown and never redirected, so
 * the client keeps every typed value and can offer a reload or retry: a session
 * that expired while the person was typing is reported as a local rejection
 * without touching the contract. `saved` is returned only with the organization
 * the server handed back for the requested slug.
 */
export async function saveOrganizationAction(
  _previous: OrganizationActionState,
  formData: FormData,
): Promise<OrganizationActionState> {
  let result: OrganizationActionState;
  try {
    const user = await currentActor();
    if (!user)
      return { status: 'rejected', reason: 'forbidden', message: ORGANIZATION_MESSAGES.forbidden };
    const app = await getApp();
    result = await runOrganizationSave(app, user.id, formData, ORGANIZATION_DETAILS_LIMITS);
  } catch {
    // Whether the session or the app failed, nothing here says whether a write happened.
    return transportRejection();
  }
  if (result.status === 'saved') {
    const submission = readOrganizationSubmission(formData);
    if (submission.ok) {
      revalidatePath(organizationPath(submission.slug));
      revalidatePath(organizationSettingsPath(submission.slug));
    }
  }
  return result;
}

/** A fresh read of the saved organization, for comparing a kept draft after an unconfirmed or refused save. */
export async function readOrganizationAction(slug: string): Promise<OrganizationReadState> {
  try {
    const user = await currentActor();
    if (!user) return { status: 'failed', message: ORGANIZATION_RELOAD_FAILED };
    const app = await getApp();
    const organization = confirmOrganizationResponse(
      slug,
      {},
      await app.getOrganization(slug, user.id),
    );
    if (!organization) return { status: 'failed', message: ORGANIZATION_RELOAD_FAILED };
    return { status: 'loaded', organization };
  } catch {
    return { status: 'failed', message: ORGANIZATION_RELOAD_FAILED };
  }
}
