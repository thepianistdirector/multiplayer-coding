import Link from 'next/link';
import { Rail } from '../../components/Shell';
import { currentActor } from '../../lib/actor';
import { getApp } from '../../lib/app-instance';
import { listActorProjects } from '../../lib/scoped';

export default async function AppHome() {
  const user = await currentActor();
  const app = await getApp();
  if (!user) {
    return (
      <main className="p-8">
        <p>Sign in to see your home.</p>
        <Link href="/auth/sign-in">Sign in</Link>
      </main>
    );
  }
  const projects = await listActorProjects(app, user.id);
  const inbox = await app.inbox(user.id);
  return (
    <div className="flex min-h-screen">
      <Rail projects={projects.map((project) => ({ slug: project.slug, name: project.name }))} />
      <main className="flex-1 p-6">
        <h1 className="text-2xl font-semibold">Welcome, {user.displayName}</h1>
        <p className="text-[var(--text-secondary)]">People join for free. Agents run locally.</p>
        <section className="mt-6 grid gap-4 md:grid-cols-2">
          <div>
            <h2 className="font-medium">Your projects</h2>
            <ul className="mt-2 space-y-2">
              {projects.map((project) => (
                <li key={project.id} className="rounded-panel bg-[var(--bg-surface)] p-3">
                  <Link href={`/p/${project.slug}`}>{project.name}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-medium">Inbox</h2>
            <ul className="mt-2 space-y-2">
              {inbox.slice(0, 8).map((item) => (
                <li key={item.id} className="rounded-panel bg-[var(--bg-surface)] p-3">
                  <div>{item.title}</div>
                  <div className="text-sm text-[var(--text-muted)]">{item.body}</div>
                </li>
              ))}
            </ul>
            <Link href="/app/inbox" className="mt-3 inline-block text-sm text-[var(--accent-secondary)]">
              Open inbox
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
