import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Bar } from '../../../../../../components/tanduna/LocationBar';
import { RoadmapEditor } from '../../../../../../components/tanduna/RoadmapEditor';
import { currentActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { saveRoadmap } from './actions';

export const metadata: Metadata = { title: 'Edit roadmap' };

export default async function ProjectRoadmapPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const user = await currentActor();
  if (!user) notFound();
  const { projectSlug } = await params;
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, user.id));
  if (!(await app.capabilitiesFor(user.id, project)).has('project.configure')) notFound();
  const view = await loadOrNotFound(() => app.getProjectRoadmap(project.slug, user.id));
  const href = `/projects/${project.slug}`;

  return (
    <>
      <Bar crumbs={[{ label: project.name, href }, { label: 'Settings', href: href + '/settings' }, { label: 'Roadmap' }]} />
      <main className="td-content">
        <RoadmapEditor key={project.id} name={project.name} slug={project.slug} initial={view} save={saveRoadmap.bind(null, project.slug)} />
      </main>
    </>
  );
}
