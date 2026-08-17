import Link from 'next/link';
import { Rail } from '../../components/Shell';
import { currentActor } from '../../lib/actor';
import { getApp } from '../../lib/app-instance';
import { listPublicJams } from '../../lib/scoped';

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = '' } = await searchParams;
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const projects = await app.searchProjects(viewerId, q);
  const jam = (await listPublicJams(app))[0];
  return (
    <div className="flex min-h-screen">
      <Rail projects={(await app.searchProjects(viewerId)).slice(0, 6)} />
      <div className="flex-1">
        <div className="border-b border-[var(--border-subtle)] px-6 py-4">
          <h1 className="text-xl font-semibold">Explore</h1>
          <form>
            <input
              name="q"
              defaultValue={q}
              placeholder="Search public projects, needs, people, releases"
              className="mt-3 w-full max-w-xl rounded-control border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </form>
        </div>
        {jam ? (
          <Link
            href={`/jams/${jam.slug}`}
            className="m-6 block overflow-hidden rounded-market border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6"
          >
            <div className="text-xs uppercase tracking-wide text-[var(--accent-secondary)]">Sponsored Build Jam</div>
            <div className="text-2xl font-semibold">{jam.name}</div>
            <p className="text-[var(--text-secondary)]">{jam.description}</p>
          </Link>
        ) : null}
        <div className="grid gap-4 px-6 pb-10 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => (
            <Link
              key={project.id}
              href={`/projects/${project.slug}`}
              className="rounded-panel border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex justify-between text-xs text-[var(--text-muted)]">
                <span>{project.visibility}</span>
                <span>{project.category}</span>
              </div>
              <h2 className="mt-2 text-lg font-medium">{project.name}</h2>
              <p className="text-[var(--text-secondary)]">{project.tagline}</p>
              <div className="mt-3 text-sm text-[var(--accent-secondary)]">Join for free</div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
