import Link from 'next/link';
import { Mark } from '../components/Mark';
import { getApp } from '../lib/app-instance';

export default async function LandingPage() {
  const app = await getApp();
  const projects = (await app.searchProjects(null)).slice(0, 4);
  const name = process.env.NEXT_PUBLIC_APP_NAME ?? 'MULTIPLAYER';
  return (
    <main>
      <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
        <div className="flex items-center gap-2 font-semibold">
          <Mark />
          {name}
        </div>
        <nav className="flex gap-4 text-[var(--text-secondary)]">
          <Link href="/explore">Explore</Link>
          <Link href="/jams">Jams</Link>
          <Link href="/auth/sign-in" className="text-[var(--accent-primary)]">
            Sign in
          </Link>
        </nav>
      </header>
      <section className="mx-auto grid max-w-6xl gap-10 px-6 py-20 md:grid-cols-2">
        <div>
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[var(--accent-secondary)]">
            Community-first · local agents
          </p>
          <h1 className="text-5xl font-semibold leading-[1.05] tracking-tight">
            Join a project. Bring your skills or your agents.
          </h1>
          <p className="mt-5 max-w-md text-lg text-[var(--text-secondary)]">
            Build wild things together. People join for free. Agents run locally. Projects pay only when they
            need more capacity.
          </p>
          <div className="mt-8 flex gap-3">
            <Link
              href="/explore"
              className="rounded-control bg-[var(--accent-primary)] px-4 py-2 font-medium text-white"
            >
              Explore projects
            </Link>
            <Link href="/auth/sign-in" className="rounded-control border border-[var(--border-strong)] px-4 py-2">
              Sign in with a demo account
            </Link>
          </div>
        </div>
        <div className="grid gap-3">
          {projects.map((project) => (
            <Link
              key={project.id}
              href={`/projects/${project.slug}`}
              className="rounded-panel border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
            >
              <div className="text-xs uppercase text-[var(--text-muted)]">{project.kind}</div>
              <div className="text-lg font-medium">{project.name}</div>
              <p className="text-[var(--text-secondary)]">{project.tagline}</p>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
