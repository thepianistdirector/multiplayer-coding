import Link from 'next/link';
import { currentActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { getScopedPullView } from '../../../../../../lib/scoped';

export default async function PullPage({
  params,
  searchParams,
}: {
  params: Promise<{ pullNumber: string; projectSlug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { pullNumber, projectSlug } = await params;
  const { tab = 'conversation' } = await searchParams;
  const user = await currentActor();
  const app = await getApp();
  const { project, pull, run, events } = await loadOrNotFound(() =>
    getScopedPullView(app, projectSlug, pullNumber, user?.id ?? null),
  );
  const tabs = ['conversation', 'commits', 'checks', 'files', 'evidence'] as const;
  return (
    <main className="min-w-0 break-words p-6">
      <p className="text-xs text-[var(--text-muted)]">Pull request</p>
      <h1 className="text-xl font-semibold">
        #{pull.number} {pull.title}
      </h1>
      <p className="text-[var(--text-secondary)]">
        {pull.state} · {pull.draft ? 'draft' : 'ready'}
      </p>
      <p className="mt-3"><a href={pull.htmlUrl} className="td-btn" target="_blank" rel="noopener noreferrer">Open on GitHub</a></p>
      <nav className="mt-4 flex flex-wrap gap-3 text-sm">
        {tabs.map((item) => (
          <Link
            key={item}
            href={`/p/${projectSlug}/pulls/${project.id}/${pull.number}?tab=${item}`}
            className={tab === item ? 'text-[var(--accent-secondary)]' : 'text-[var(--text-muted)]'}
          >
            {item}
          </Link>
        ))}
      </nav>
      <section className="mt-4 rounded-panel bg-[var(--bg-surface)] p-4">
        {tab === 'conversation' ? (
          <p>Review and merge stay on GitHub. Tanduna shows the saved source-control record.</p>
        ) : null}
        {tab === 'commits' ? <p className="font-mono text-sm">{run?.branch ?? 'No runner branch yet.'}</p> : null}
        {tab === 'checks' ? <p>Simulated check: {run?.status === 'COMPLETED' ? 'success' : 'pending'}.</p> : null}
        {tab === 'files' ? (
          <p><a href={pull.htmlUrl} className="td-link" target="_blank" rel="noopener noreferrer">View changed files and the diff on GitHub</a>.</p>
        ) : null}
        {tab === 'evidence' ? (
          <ol className="space-y-1 whitespace-pre-wrap break-all font-mono text-sm">
            {events.map((event) => (
              <li key={event.id}>
                {event.seq}. {event.type} — {event.body}
              </li>
            ))}
            {events.length === 0 ? <li>No runner evidence yet.</li> : null}
          </ol>
        ) : null}
      </section>
      {run ? (
        <Link href={`/p/${projectSlug}/runs/${run.id}`} className="mt-4 inline-block text-[var(--accent-secondary)]">
          Open Build Room
        </Link>
      ) : null}

    </main>
  );
}
