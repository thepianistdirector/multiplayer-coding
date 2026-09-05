import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { OrganizationCreateForm } from '../../../../components/tanduna/OrganizationCreateForm';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../lib/not-found';
import {
  organizationRejectionMessage,
  readOrganizationFormValues,
  validateOrganizationForm,
  type OrganizationFormState,
} from '../../../../lib/organization-form';
import { listActorProjects } from '../../../../lib/scoped';

async function createOrganizationAction(
  _previous: OrganizationFormState,
  formData: FormData,
): Promise<OrganizationFormState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const values = readOrganizationFormValues(formData);
  const validation = validateOrganizationForm(values);
  if (!validation.ok) return { status: 'invalid', errors: validation.errors, values };

  const created = await loadOrNotFoundAsync(() => app.createOrganization(user.id, validation.input)).then(
    (organization) => ({ ok: true as const, organization }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    if (isDomainError(created.error)) {
      const { reason, message } = organizationRejectionMessage(created.error.code, created.error.message);
      return { status: 'rejected', reason, message, values };
    }
    throw created.error;
  }

  await saveApp(app);
  revalidatePath('/app');
  redirect(`/o/${created.organization.slug}`);
}

export default async function NewOrganization() {
  const user = await requireActor();
  const app = await getApp();
  const projects = await loadOrNotFound(() => listActorProjects(app, user.id));
  const viewer = { displayName: user.displayName, username: user.username };
  const nav = (
    <AppNavLinks
      projects={projects.map((project) => ({ slug: project.slug, name: project.name, visibility: project.visibility }))}
      isJamHost={user.isJamHost}
      viewer={viewer}
    />
  );

  return (
    <AppFrame viewer={viewer} sidebar={nav}>
      <Bar crumbs={[{ label: 'Home', href: '/app' }, { label: 'New organization' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="New organization"
          sub="Create a shared identity for a group of people and its projects. You become the organization owner."
        />
        <OrganizationCreateForm action={createOrganizationAction} />
      </main>
    </AppFrame>
  );
}
