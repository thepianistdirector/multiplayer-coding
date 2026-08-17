import { redirect } from 'next/navigation';
import { currentActor, requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import { getScopedTaskView } from '../../../../../lib/scoped';

async function pledgeAction(formData: FormData) {
  'use server';
  const taskId = String(formData.get('taskId'));
  const runnerId = String(formData.get('runnerId'));
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() =>
    app.offerPledge(user.id, {
      taskId,
      runnerId,
      adapter: 'simulated',
      capabilityLabel: 'codex-sim',
      maxDurationMs: Number(formData.get('hours') ?? 2) * 3600_000,
      maxAttempts: 2,
      autoStart: formData.get('autoStart') === 'on',
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: `sig:${user.id}:${taskId}`,
    }),
  );
  await saveApp(app);
}

async function acceptAction(formData: FormData) {
  'use server';
  const pledgeId = String(formData.get('pledgeId'));
  const slug = String(formData.get('slug'));
  const user = await requireActor();
  const app = await getApp();
  const accepted = await loadOrNotFoundAsync(() => app.acceptPledge(user.id, pledgeId));
  await saveApp(app);
  redirect(`/p/${slug}/runs/${accepted.run.id}`);
}

export default async function TaskPage({
  params,
}: {
  params: Promise<{ projectSlug: string; taskId: string }>;
}) {
  const { projectSlug, taskId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { task, pledges, runners } = await loadOrNotFound(() =>
    getScopedTaskView(app, projectSlug, taskId, user?.id ?? null),
  );
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">{task.title}</h1>
      <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
        revision {task.revision} · {task.revisionHash.slice(0, 12)}
      </p>
      <ul className="mt-4 list-disc pl-5 text-[var(--text-secondary)]">
        {task.acceptanceCriteria.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {user ? (
        <form action={pledgeAction} className="mt-6 grid max-w-md gap-2 rounded-panel bg-[var(--bg-surface)] p-4">
          <input type="hidden" name="taskId" value={task.id} />
          <label>
            Personal Runner
            <select name="runnerId" className="mt-1 w-full rounded-control bg-[var(--bg-elevated)] px-2 py-1">
              {runners.map((runner) => (
                <option key={runner.id} value={runner.id}>
                  {runner.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Max hours
            <input name="hours" defaultValue="2" className="mt-1 w-full rounded-control bg-[var(--bg-elevated)] px-2 py-1" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="autoStart" defaultChecked /> Auto-start when accepted
          </label>
          <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">
            Contribute with my runner
          </button>
        </form>
      ) : null}
      <section className="mt-6">
        <h2 className="font-medium">Pledges</h2>
        {pledges.map((pledge) => (
          <div key={pledge.id} className="mt-2 flex items-center justify-between rounded-panel bg-[var(--bg-surface)] p-3">
            <div>
              {pledge.status} · {pledge.adapter} · {pledge.taskRevisionHash.slice(0, 8)}
              {pledge.status === 'INVALIDATED' ? (
                <div className="text-xs text-[var(--danger)]">Task revision changed. Sign a new pledge.</div>
              ) : null}
            </div>
            {user ? (
              <form action={acceptAction}>
                <input type="hidden" name="pledgeId" value={pledge.id} />
                <input type="hidden" name="slug" value={projectSlug} />
                <button className="text-sm text-[var(--accent-secondary)]">Accept</button>
              </form>
            ) : null}
          </div>
        ))}
      </section>
    </main>
  );
}
