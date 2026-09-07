import Link from 'next/link';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { listProjectBuildSlots } from '../../../../lib/scoped';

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
        {activeCount} of {max} active Build Slots.
      </p>
      <p className="td-hint mt-4">Build Slot activation: Soon. Existing slots remain available below.</p>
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
