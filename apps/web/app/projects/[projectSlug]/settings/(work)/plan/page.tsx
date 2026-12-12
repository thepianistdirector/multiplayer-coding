import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Bar } from '../../../../../../components/tanduna/LocationBar';
import { PlanEditor } from '../../../../../../components/tanduna/PlanEditor';
import { currentActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { previewPlan, readPlan, savePlan } from './actions';

export const metadata: Metadata = { title: 'Waves and prerequisites' };

export default async function ProjectPlanPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const actor = await currentActor();
  if (!actor) notFound();
  const { projectSlug } = await params;
  const app = await getApp();
  const { name, slug, id } = await loadOrNotFound(() => app.getPublicProject(projectSlug, actor.id));
  const result = await readPlan(slug);
  if (result.status === 'unavailable') notFound();
  const href = `/projects/${slug}`;
  return (
    <>
      <Bar crumbs={[{ label: name, href }, { label: 'Settings', href: href + '/settings' }, { label: 'Waves and prerequisites' }]} />
      <main className="td-content">
        {result.status === 'loaded' ? (
          <PlanEditor key={id} slug={slug} name={name} initial={result.plan}
            read={readPlan.bind(null, slug)} review={previewPlan.bind(null, slug)} save={savePlan.bind(null, slug)} />
        ) : (
          <>
            <h1 className="td-title">Waves and prerequisites</h1>
            <p className="td-sub">{result.status === 'conflict' ? 'The plan changed while it was loading.' : 'The complete plan could not be loaded.'} No edits were made.</p>
            <a className="td-btn mt-4" href={href + '/settings/plan'}>Reload plan</a>{' '}
            <Link className="td-btn mt-4" href={href + '/settings'}>Back to settings</Link>
          </>
        )}
      </main>
    </>
  );
}
