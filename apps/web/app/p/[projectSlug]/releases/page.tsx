import Link from 'next/link';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectReleases } from '../../../../lib/scoped';

export default async function ReleasesPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, releases } = await loadOrNotFound(() => listProjectReleases(app, projectSlug, user?.id ?? null));
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Releases</h1>
      <p className="text-[var(--text-secondary)]">Published releases for {project.name}.</p>
      <ul className="mt-4 space-y-2">
        {releases.map((release) => (
          <li key={release.id}>
            <Link href={`/projects/${project.slug}/releases/${release.id}`}>
              {release.title} · {release.tag}
            </Link>
          </li>
        ))}
      </ul>
      {releases.length === 0 ? <p className="mt-4 text-[var(--text-muted)]">No releases yet.</p> : null}
    </main>
  );
}
