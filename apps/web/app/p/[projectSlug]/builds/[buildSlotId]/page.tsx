import Link from 'next/link';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { getScopedBuildSlotView } from '../../../../../lib/scoped';

export default async function SlotPage({
  params,
}: {
  params: Promise<{ projectSlug: string; buildSlotId: string }>;
}) {
  const { projectSlug, buildSlotId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { slot, task, runs } = await loadOrNotFound(() =>
    getScopedBuildSlotView(app, projectSlug, buildSlotId, user?.id ?? null),
  );
  return (
    <main className="p-6">
      <p className="text-xs uppercase text-[var(--text-muted)]">Active Build Slot</p>
      <h1 className="text-xl font-semibold">{slot.title}</h1>
      <p className="mt-1 text-[var(--text-secondary)]">{slot.status}</p>
      {task ? (
        <p className="mt-4">
          Linked task:{' '}
          <Link href={`/p/${projectSlug}/tasks/${task.id}`} className="text-[var(--accent-secondary)]">
            {task.title}
          </Link>
        </p>
      ) : (
        <p className="mt-4 text-[var(--text-muted)]">No task bound yet.</p>
      )}
      <h2 className="mt-6 font-medium">Runs in this workstream</h2>
      <ul className="mt-2 space-y-2">
        {runs.map((run) => (
          <li key={run.id} className="rounded-panel bg-[var(--bg-surface)] px-3 py-2">
            <Link href={`/p/${projectSlug}/runs/${run.id}`}>
              {run.status} · {run.branch ?? 'no branch'}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
