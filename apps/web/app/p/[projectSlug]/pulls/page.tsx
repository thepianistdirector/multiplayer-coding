import Link from 'next/link';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectPulls } from '../../../../lib/scoped';

export default async function PullsPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, pulls } = await loadOrNotFound(() => listProjectPulls(app, projectSlug, user?.id ?? null));
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Pull requests</h1>
      <p className="text-[var(--text-secondary)]">GitHub remains the source of truth. Auto-merge is disabled.</p>
      <ul className="mt-4 divide-y divide-[var(--border-subtle)] rounded-panel border border-[var(--border-subtle)]">
        {pulls.map((pr) => (
          <li key={pr.id} className="flex items-center justify-between px-4 py-3">
            <Link href={`/p/${projectSlug}/pulls/${project.id}/${pr.number}`}>
              #{pr.number} {pr.title}
            </Link>
            <span className="text-xs text-[var(--text-muted)]">
              {pr.draft ? 'draft' : 'ready'} · {pr.state}
            </span>
          </li>
        ))}
      </ul>
      {pulls.length === 0 ? <p className="mt-4 text-[var(--text-muted)]">No draft PRs yet.</p> : null}
    </main>
  );
}
