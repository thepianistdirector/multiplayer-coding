import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { OrganizationCreateForm } from '../../../../components/tanduna/OrganizationCreateForm';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { createOrganizationAction } from './actions';
import { listActorProjects } from '../../../../lib/scoped';

export default async function NewOrganization() {
  const user = await requireActor('/app/organizations/new');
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
