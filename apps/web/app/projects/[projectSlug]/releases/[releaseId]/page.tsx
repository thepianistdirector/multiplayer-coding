import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { getScopedRelease } from '../../../../../lib/scoped';

export default async function ReleasePage({
  params,
}: {
  params: Promise<{ projectSlug: string; releaseId: string }>;
}) {
  const { projectSlug, releaseId } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { release } = await loadOrNotFound(() => getScopedRelease(app, projectSlug, releaseId, user?.id ?? null));
  return (
    <main className="p-6">
      <h1 className="text-2xl font-semibold">{release.title}</h1>
      <p className="text-sm text-[var(--text-muted)]">{release.tag}</p>
      <p className="mt-3">{release.body}</p>
    </main>
  );
}
