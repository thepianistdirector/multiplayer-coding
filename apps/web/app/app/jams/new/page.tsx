import Link from 'next/link';
import { AppNavLinks } from '../../../../components/tanduna/AppNav';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { JamCreateForm } from '../../../../components/tanduna/JamCreateForm';
import { Bar, ContentTitle } from '../../../../components/tanduna/LocationBar';
import { requireActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { createJamAction } from './actions';
import { listActorProjects } from '../../../../lib/scoped';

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
        {user.isJamHost || user.isPlatformAdmin ? <JamCreateForm action={createJamAction} /> : <div className="td-notice mt-6">
            <p>Build jam creation is available to designated hosts. You can browse and join existing jams.</p>
            <p className="mt-3">
              <Link href="/jams" className="td-btn td-btn-sm">
                Browse build jams
              </Link>
            </p>
          </div>}
      </main>
    </AppFrame>
  );
}
