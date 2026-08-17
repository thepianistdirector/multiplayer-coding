import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { getScopedRunView } from '../../../../../lib/scoped';
import { cancelRun, startSim } from './actions';

export default async function RunPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; runId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { projectSlug, runId } = await params;
  const { tab = 'activity' } = await searchParams;
  const user = await currentActor();
  const app = await getApp();
  const { run, events, pull, task, canCancel } = await loadOrNotFound(() =>
    getScopedRunView(app, projectSlug, runId, user?.id ?? null),
  );
  const tabs = ['activity', 'diff', 'preview', 'tests', 'logs', 'checkpoints'] as const;
  const visible =
    tab === 'checkpoints'
      ? events.filter((event) => event.type === 'checkpoint')
      : tab === 'tests'
        ? events.filter((event) => event.type === 'tests')
        : events;
  return (
    <main className="p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Build Room</h1>
          <p className="text-sm text-[var(--text-muted)]">
            {run.status} · {run.branch ?? 'no branch yet'} · {task?.title ?? 'task'}
          </p>
        </div>
        <div className="flex gap-2">
          <form action={startSim}>
            <input type="hidden" name="runId" value={run.id} />
            <input type="hidden" name="slug" value={projectSlug} />
            <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">
              Start simulated runner
            </button>
          </form>
          {canCancel && run.status !== 'COMPLETED' && run.status !== 'CANCELLED' ? (
            <form action={cancelRun}>
              <input type="hidden" name="runId" value={run.id} />
              <input type="hidden" name="slug" value={projectSlug} />
              <button className="rounded-control border border-[var(--danger)] px-3 py-2 text-[var(--danger)]">
                Cancel
              </button>
            </form>
          ) : null}
        </div>
      </header>
      <nav className="mt-4 flex flex-wrap gap-3 text-sm">
        {tabs.map((item) => (
          <a
            key={item}
            href={`/p/${projectSlug}/runs/${run.id}?tab=${item}`}
            className={tab === item ? 'text-[var(--accent-secondary)]' : 'text-[var(--text-muted)]'}
          >
            {item}
          </a>
        ))}
      </nav>
      {tab === 'diff' ? (
        <p className="mt-4 text-[var(--text-secondary)]">
          Diff is hosted on GitHub. Branch {run.branch ?? 'is not created yet'}. Auto-merge is disabled.
        </p>
      ) : tab === 'preview' ? (
        <p className="mt-4 text-[var(--text-secondary)]">Preview URLs attach when the runner publishes an artifact.</p>
      ) : (
        <ol className="mt-4 space-y-2">
          {visible.map((event) => (
            <li key={event.id} className="rounded-panel bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm">
              {event.seq}. {event.type} — {event.body}
            </li>
          ))}
          {visible.length === 0 ? <li className="text-[var(--text-muted)]">No {tab} events yet.</li> : null}
        </ol>
      )}
      {pull ? (
        <p className="mt-4">
          <a href={`/p/${projectSlug}/pulls/${run.projectId}/${pull.number}`} className="text-[var(--accent-secondary)]">
            Draft PR #{pull.number}
          </a>{' '}
          opened. Auto-merge is disabled.
        </p>
      ) : null}
    </main>
  );
}
