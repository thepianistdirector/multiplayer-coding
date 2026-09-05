import { requireActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { listPersonalRunners } from '../../../lib/scoped';

export default async function RunnersPage() {
  const user = await requireActor();
  const app = await getApp();
  const runners = await listPersonalRunners(app, user.id);
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Personal Runners</h1>
      <p className="mt-3 text-[var(--text-secondary)]">
        Connecting a personal computer is upcoming. Runner execution is not available in this beta.
      </p>
      {runners.length > 0 ? <h2 className="mt-6 font-medium">Saved runner records</h2> : null}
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
