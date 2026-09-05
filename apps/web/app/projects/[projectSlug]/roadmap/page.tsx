import Link from 'next/link';
import { SiteFrame } from '../../../../components/tanduna/Frame';
import { TaskPublicationPlan } from '../../../../components/tanduna/TaskPublicationPlan';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';

/** Published plans keep their own frozen ordering; separate polls do not form a global wave sequence. */
export default async function PublishedRoadmapPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ cursor?: string | string[] }>;
}) {
  const { projectSlug } = await params,
    query = await searchParams;
  const actor = await currentActor(),
    app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, actor?.id ?? null));
  const raw = Array.isArray(query.cursor) ? query.cursor[0] : query.cursor;
  const result = await loadOrNotFound(() =>
    app.listPublishedTaskPlans(projectSlug, actor?.id ?? null, raw ? { cursor: raw } : {}),
  );
  const base = `/projects/${projectSlug}/roadmap`;
  return (
    <SiteFrame viewer={actor ? { displayName: actor.displayName, username: actor.username } : null}>
      <main className="td-content td-content-wide mx-auto min-w-0 space-y-6">
        <p>
          <Link className="td-link" href={`/projects/${projectSlug}`}>
            {project.name}
          </Link>
        </p>
        <h1 className="text-2xl font-medium">Published task plans</h1>
        <p>
          Each approved poll has its own frozen waves and task order. These plans record a review of
          written instructions and poll approval; they do not establish completed work.
        </p>
        {result.reset ? (
          <p role="status" className="td-notice">
            That page no longer matches this roadmap. Showing the latest published plans.
          </p>
        ) : null}
        {!result.plans.length ? (
          <p className="td-notice">
            {raw
              ? 'No published plans are on this page. Return to the latest plans to continue.'
              : 'No reviewed task plan has been published yet. Legacy tasks remain explicitly unreviewed on the project’s task list.'}
          </p>
        ) : null}
        {result.plans.map((publication) => (
          <article
            key={publication.id}
            className="min-w-0 space-y-4 border-t border-[var(--border-subtle)] pt-6"
          >
            <h2 className="text-lg font-medium break-words">
              <Link
                className="td-link"
                href={`/p/${projectSlug}/proposals/${publication.proposalId}`}
              >
                {publication.request.snapshot.approval.title}
              </Link>
            </h2>
            <p className="text-sm td-muted">
              Published{' '}
              {publication.publishedAt === null
                ? 'date not recorded'
                : new Date(publication.publishedAt).toISOString().slice(0, 10)}{' '}
              · Wave numbering belongs to this plan.
            </p>
            <TaskPublicationPlan
              publication={publication}
              optionLabel={publication.optionKey}
              projectSlug={projectSlug}
            />
          </article>
        ))}
        {result.nextCursor || raw ? (
          <nav aria-label="Published plan pages" className="flex flex-wrap gap-3">
            {raw ? (
              <Link className="td-btn td-btn-sm" href={base}>
                Latest plans
              </Link>
            ) : null}
            {result.nextCursor ? (
              <Link
                className="td-btn td-btn-sm"
                href={`${base}?cursor=${encodeURIComponent(result.nextCursor)}`}
              >
                Older plans
              </Link>
            ) : null}
          </nav>
        ) : null}
      </main>
    </SiteFrame>
  );
}
