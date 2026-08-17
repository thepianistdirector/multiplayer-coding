import { requireActor } from '../../../lib/actor';
import { getApp, saveApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { listPersonalRunners } from '../../../lib/scoped';

async function pair() {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  await loadOrNotFound(() =>
    app.pairRunner(user.id, {
      name: `${user.username} laptop`,
      ownership: 'PERSONAL',
      publicKey: `pk-${user.id}`,
    }),
  );
  await saveApp(app);
}

export default async function RunnersPage() {
  const user = await requireActor();
  const app = await getApp();
  const runners = await listPersonalRunners(app, user.id);
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Personal Runners</h1>
      <form action={pair}>
        <button className="mt-3 rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">
          Pair this machine
        </button>
      </form>
      <ul className="mt-4">
        {runners.map((runner) => (
          <li key={runner.id}>
            {runner.name} · {runner.status} · {runner.ownership}
          </li>
        ))}
      </ul>
    </main>
  );
}
