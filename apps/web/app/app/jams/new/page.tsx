import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isDomainError } from '@multiplayer/domain';
import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { JamCreateForm } from '../../../../components/tanduna/JamCreateForm';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import {
  JAM_DURATION_MS,
  jamRejectionMessage,
  readJamFormValues,
  validateJamForm,
  type JamFormState,
} from '../../../../lib/jam-form';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../lib/not-found';
import { listActorProjects } from '../../../../lib/scoped';

async function create(_previous: JamFormState, formData: FormData): Promise<JamFormState> {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const values = readJamFormValues(formData);
  const validation = validateJamForm(values);
  if (!validation.ok) return { status: 'invalid', errors: validation.errors, values };

  const startsAt = Date.now();
  const created = await loadOrNotFoundAsync(() =>
    app.createJam(user.id, {
      ...validation.input,
      startsAt,
      endsAt: startsAt + JAM_DURATION_MS,
    }),
  ).then(
    (jam) => ({ ok: true as const, jam }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  if (!created.ok) {
    if (isDomainError(created.error)) {
      const rejection = jamRejectionMessage(created.error.code, created.error.message);
      return { status: 'rejected', ...rejection, values };
    }
    throw created.error;
  }

  await saveApp(app);
  revalidatePath('/jams');
  redirect(`/jams/${created.jam.slug}`);
}

export default async function NewJam() {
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
      <Bar crumbs={[{ label: 'Home', href: '/app' }, { label: 'Build jams', href: '/jams' }, { label: 'New' }]} />
      <main className="td-content td-content-narrow">
        <ContentTitle
          title="New build jam"
          sub="Create a public event for teams to register projects and share submissions."
        />
        <JamCreateForm action={create} />
      </main>
    </AppFrame>
  );
}
