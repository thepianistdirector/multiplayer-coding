import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { listProjectHome } from '../../../lib/scoped';

export default async function ProjectHome({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, slots, runs, memberCount } = await loadOrNotFound(() =>
    listProjectHome(app, projectSlug, user?.id ?? null),
  );
  return (
    <main className="p-6">
      <h1 className="text-2xl font-semibold">{project.name}</h1>
      <p className="text-[var(--text-secondary)]">{project.tagline}</p>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <article className="rounded-panel bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Active Build Slots</div>
          <div className="text-2xl">{slots.filter((slot) => slot.status === 'ACTIVE').length}</div>
        </article>
        <article className="rounded-panel bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Runs</div>
          <div className="text-2xl">{runs.length}</div>
        </article>
        <article className="rounded-panel bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Members</div>
          <div className="text-2xl">{memberCount}</div>
        </article>
      </div>
    </main>
  );
}
