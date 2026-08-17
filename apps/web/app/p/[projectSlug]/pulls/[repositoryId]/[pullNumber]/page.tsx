import Link from 'next/link';
import { currentActor, requireActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { getScopedPullView } from '../../../../../../lib/scoped';

async function reviewAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const number = String(formData.get('number'));
  await loadOrNotFound(async () => {
    const { project, pull } = await app.getScopedPull(slug, number, user.id);
    await app.reviewPullRequest(user.id, project.id, pull.id, formData.get('approved') === 'yes');
  });
  await saveApp(app);
}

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
  const { project, pull, run, events, canReview } = await loadOrNotFound(() =>
    getScopedPullView(app, projectSlug, pullNumber, user?.id ?? null),
  );
  const tabs = ['conversation', 'commits', 'checks', 'files', 'evidence'] as const;
  return (
    <main className="p-6">
      <p className="text-xs text-[var(--text-muted)]">Draft pull request · auto-merge disabled · no production deploy</p>
      <h1 className="text-xl font-semibold">
        #{pull.number} {pull.title}
      </h1>
      <p className="text-[var(--text-secondary)]">
        {pull.state} · {pull.draft ? 'draft' : 'ready'} · {pull.htmlUrl}
      </p>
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
          <p>Review comments stay on GitHub. MULTIPLAYER records the decision and links the task revision.</p>
        ) : null}
        {tab === 'commits' ? <p className="font-mono text-sm">{run?.branch ?? 'No runner branch yet.'}</p> : null}
        {tab === 'checks' ? <p>Simulated check: {run?.status === 'COMPLETED' ? 'success' : 'pending'}.</p> : null}
        {tab === 'files' ? (
          <p>File tree and split diff render against GitHub. This surface does not host git objects.</p>
        ) : null}
        {tab === 'evidence' ? (
          <ol className="space-y-1 font-mono text-sm">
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
      {canReview ? (
        <form action={reviewAction} className="mt-6 flex gap-2">
          <input type="hidden" name="slug" value={projectSlug} />
          <input type="hidden" name="number" value={String(pull.number)} />
          <button name="approved" value="yes" className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">
            Approve
          </button>
          <button name="approved" value="no" className="rounded-control border border-[var(--border-strong)] px-3 py-2">
            Request changes
          </button>
        </form>
      ) : null}
    </main>
  );
}
