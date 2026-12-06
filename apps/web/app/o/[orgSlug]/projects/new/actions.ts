'use server';

import { revalidatePath } from 'next/cache';
import { isDomainError } from '@multiplayer/domain';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import {
  ORGANIZATION_ACCESS_MESSAGE,
  ORGANIZATION_DENIED_CODES,
  ORGANIZATION_UNCONFIRMED_MESSAGE,
  isOrganizationMember,
  organizationProjectsPath,
  type FixedOrganization,
} from '../../../../../lib/organization-project-form';
import { runProjectCreateAction } from '../../../../../lib/project-create-action';
import { readProjectFormValues, type ProjectFormState } from '../../../../../lib/project-create-form';

/**
 * Creates a project inside one organization. The organization comes from the
 * route slug the page bound to this action, never from the form; the actor comes
 * from the session. Before anything is written, including staged image details,
 * the organization and this actor's membership are read again. Every refusal is
 * returned as state with the submitted values, so the form keeps what was typed:
 * an expired session or a rejected membership is a retained-form denial, not a
 * redirect. `created` is returned only after the core confirmed a project inside
 * exactly this organization and the organization's project list was revalidated.
 */
export async function createOrganizationProjectAction(
  orgSlug: string,
  _previous: ProjectFormState,
  formData: FormData,
): Promise<ProjectFormState> {
  const values = readProjectFormValues(formData);
  const denied: ProjectFormState = { status: 'rejected', reason: 'forbidden', message: ORGANIZATION_ACCESS_MESSAGE, values };
  if (typeof orgSlug !== 'string' || orgSlug.length === 0) return denied;
  let organization: FixedOrganization;
  let created: Awaited<ReturnType<typeof runProjectCreateAction>>;
  try {
    const user = await currentActor();
    if (!user) return denied;
    const app = await getApp();
    const org = await app.getOrganization(orgSlug, user.id);
    if (org.slug !== orgSlug) return denied;
    const { members } = await app.listOrganizationMembers(orgSlug, user.id);
    if (!isOrganizationMember(members, user.id)) return denied;
    organization = { id: org.id, slug: org.slug };
    created = await runProjectCreateAction(app, user.id, formData, organization);
  } catch (error) {
    if (isDomainError(error) && ORGANIZATION_DENIED_CODES.has(error.code)) return denied;
    // Whether the session, the app or a read failed, nothing here says a project exists.
    return { status: 'rejected', reason: 'transport', message: ORGANIZATION_UNCONFIRMED_MESSAGE, values };
  }
  if (created.status !== 'success') return created;
  revalidatePath(organizationProjectsPath(organization.slug));
  revalidatePath(`/o/${organization.slug}`);
  revalidatePath('/app');
  revalidatePath('/explore');
  revalidatePath(`/p/${created.project.slug}`, 'layout');
  revalidatePath(`/projects/${created.project.slug}`);
  return {
    status: 'created',
    projectSlug: created.project.slug,
    imageDetailsApplied: created.imageDetailsApplied,
    message: created.message,
    organizationSlug: organization.slug,
  };
}
