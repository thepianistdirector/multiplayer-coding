'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import {
  organizationRejectionMessage,
  readOrganizationFormValues,
  validateOrganizationForm,
  type OrganizationFormState,
} from '../../../../lib/organization-form';

export async function createOrganizationAction(
  _previous: OrganizationFormState,
  formData: FormData,
): Promise<OrganizationFormState> {
  const user = await requireActor('/app/organizations/new');
  const app = await getApp();
  const values = readOrganizationFormValues(formData);
  const validation = validateOrganizationForm(values);
  if (!validation.ok) return { status: 'invalid', errors: validation.errors, values };

  let organization;
  try {
    organization = await app.createOrganization(user.id, validation.input);
  } catch (error) {
    if (!isDomainError(error)) throw error;
    const { reason, message } = organizationRejectionMessage(error.code, error.message);
    if (reason === 'conflict') {
      // A lost response can follow a committed creation. Offer the existing result
      // only after the ordinary scoped read confirms this actor is its owner.
      const existing = await app.listOrganizationMembers(validation.input.slug, user.id).catch((lookupError: unknown) => {
        if (isDomainError(lookupError) && (lookupError.code === 'NOT_FOUND' || lookupError.code === 'FORBIDDEN')) return null;
        throw lookupError;
      });
      if (existing?.members.some((member) => member.userId === user.id && member.role === 'ORG_OWNER')) {
        await saveApp(app);
        revalidatePath('/app');
        return {
          status: 'rejected', reason, values,
          message: 'An organization you own already uses this address.',
          existingOrganization: { slug: existing.org.slug, name: existing.org.name },
        };
      }
    }
    return { status: 'rejected', reason, message, values };
  }

  await saveApp(app);
  revalidatePath('/app');
  redirect(`/o/${organization.slug}`);
}
