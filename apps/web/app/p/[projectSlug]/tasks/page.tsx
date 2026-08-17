import Link from 'next/link';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectTasks } from '../../../../lib/scoped';

export default async function TasksPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { tasks } = await loadOrNotFound(() => listProjectTasks(app, projectSlug, user?.id ?? null));
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Quests</h1>
      <ul className="mt-4 divide-y divide-[var(--border-subtle)] rounded-panel border border-[var(--border-subtle)]">
        {tasks.map((task) => (
          <li key={task.id} className="flex items-center justify-between px-4 py-3">
            <Link href={`/p/${projectSlug}/tasks/${task.id}`}>{task.title}</Link>
            <span className="text-xs text-[var(--text-muted)]">
              {task.status} · rev {task.revision}
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
