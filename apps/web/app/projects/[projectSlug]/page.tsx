import Link from 'next/link';
import { currentActor, requireActor } from '../../../lib/actor';
import { getApp, saveApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { listPublicProjectOverview } from '../../../lib/scoped';

async function join(formData: FormData) {
  'use server';
  const slug = String(formData.get('slug'));
  const user = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(slug, user.id));
  await loadOrNotFound(() => app.joinCommunity(user.id, project.id));
  await saveApp(app);
}

export default async function PublicProjectPage({
  params,
}: {
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, tasks, releases } = await loadOrNotFound(() =>
    listPublicProjectOverview(app, projectSlug, user?.id ?? null),
  );
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <p className="text-xs uppercase text-[var(--text-muted)]">
        {project.visibility} · {project.kind}
      </p>
      <h1 className="text-3xl font-semibold">{project.name}</h1>
      <p className="mt-2 text-[var(--text-secondary)]">{project.tagline}</p>
      <div className="mt-6 flex gap-3">
        {user ? (
          <form action={join}>
            <input type="hidden" name="slug" value={project.slug} />
            <button className="rounded-control bg-[var(--accent-primary)] px-4 py-2 text-white">
              Join community — free
            </button>
          </form>
        ) : (
          <Link href="/auth/sign-in" className="rounded-control bg-[var(--accent-primary)] px-4 py-2 text-white">
            Sign in to join free
          </Link>
        )}
        <Link href={`/p/${project.slug}`} className="rounded-control border border-[var(--border-strong)] px-4 py-2">
          Open workspace
        </Link>
      </div>
      <section className="mt-10">
        <h2 className="font-medium">Open quests</h2>
        <ul className="mt-3 space-y-2">
          {tasks.map((task) => (
            <li key={task.id} className="rounded-panel bg-[var(--bg-surface)] p-3">
              <Link href={`/p/${project.slug}/tasks/${task.id}`}>{task.title}</Link>
              <div className="text-xs text-[var(--text-muted)]">rev {task.revision}</div>
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-8">
        <h2 className="font-medium">Releases</h2>
        {releases.map((release) => (
          <Link
            key={release.id}
            href={`/projects/${project.slug}/releases/${release.id}`}
            className="mt-2 block rounded-panel bg-[var(--bg-surface)] p-3"
          >
            {release.title} · {release.tag}
          </Link>
        ))}
      </section>
    </main>
  );
}
