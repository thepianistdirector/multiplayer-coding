import { requireActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { listPersonalRunners } from '../../../lib/scoped';

export default async function RunnersPage() {
  const user = await requireActor();
  const app = await getApp();
  const runners = await listPersonalRunners(app, user.id);
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Runners <span className="td-tag" data-tone="info" data-dot="true">Soon</span></h1>
      <p className="mt-3 text-[var(--text-secondary)]">Connect a computer that runs tasks for you.</p>
      {runners.length > 0 ? <h2 className="mt-6 font-medium">Saved runners</h2> : null}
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
