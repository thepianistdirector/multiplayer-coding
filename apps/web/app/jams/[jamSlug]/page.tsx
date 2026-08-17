import Link from 'next/link';
import { currentActor, requireActor } from '../../../lib/actor';
import { getApp, saveApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { getJamBySlug, listActorProjects } from '../../../lib/scoped';

async function register(formData: FormData) {
  'use server';
  const jamId = String(formData.get('jamId'));
  const projectId = String(formData.get('projectId'));
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() => app.registerJamTeam(user.id, jamId, `${user.username}-team`, projectId));
  await saveApp(app);
}

export default async function JamDetail({ params }: { params: Promise<{ jamSlug: string }> }) {
  const { jamSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { jam, tracks } = await loadOrNotFound(() => getJamBySlug(app, jamSlug));
  const projects = user ? await listActorProjects(app, user.id) : [];
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="text-3xl font-semibold">{jam.name}</h1>
      <p className="mt-2 text-[var(--text-secondary)]">{jam.description}</p>
      <h2 className="mt-8 font-medium">Tracks</h2>
      <div className="mt-2 flex gap-2">
        {tracks.map((track) => (
          <span key={track.id} className="rounded-control bg-[var(--bg-elevated)] px-2 py-1">
            {track.name}
          </span>
        ))}
      </div>
      {user ? (
        <form action={register} className="mt-6 flex gap-2">
          <input type="hidden" name="jamId" value={jam.id} />
          <select name="projectId" className="rounded-control bg-[var(--bg-elevated)] px-2 py-1">
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">
            Register a team
          </button>
        </form>
      ) : null}
      <Link href={`/jams/${jam.slug}/submissions`} className="mt-6 inline-block text-[var(--accent-secondary)]">
        Submission gallery
      </Link>
    </main>
  );
}
