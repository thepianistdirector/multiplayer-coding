import Link from 'next/link';
import { currentActor, requireActor } from '../../../../lib/actor';
import { getApp, saveApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectBuildSlots } from '../../../../lib/scoped';

async function activate(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  await loadOrNotFound(async () => {
    const project = await app.getPublicProject(slug, user.id);
    await app.activateBuildSlot(user.id, project.id, String(formData.get('title') || 'New workstream'));
  });
  await saveApp(app);
}

export default async function BuildsPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { slots, activeCount, max } = await loadOrNotFound(() =>
    listProjectBuildSlots(app, projectSlug, user?.id ?? null),
  );
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Build Slots</h1>
      <p className="text-[var(--text-secondary)]">
        {activeCount} of {max} quota-consuming slots. Completing or cancelling frees capacity.
      </p>
      {user ? (
        <form action={activate} className="mt-4 flex gap-2">
          <input type="hidden" name="slug" value={projectSlug} />
          <input
            name="title"
            placeholder="Workstream title"
            className="rounded-control bg-[var(--bg-elevated)] px-3 py-2"
          />
          <button className="rounded-control bg-[var(--accent-primary)] px-3 py-2 text-white">Activate slot</button>
        </form>
      ) : null}
      <ul className="mt-4 divide-y divide-[var(--border-subtle)] rounded-panel border border-[var(--border-subtle)]">
        {slots.map((slot) => (
          <li key={slot.id} className="flex items-center justify-between px-4 py-3">
            <Link href={`/p/${projectSlug}/builds/${slot.id}`}>{slot.title}</Link>
            <span className="text-xs text-[var(--text-muted)]">{slot.status}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
