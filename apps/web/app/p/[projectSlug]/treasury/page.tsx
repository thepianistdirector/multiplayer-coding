import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import { getProjectTreasury } from '../../../../lib/scoped';

export default async function TreasuryPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, balanceMicro } = await loadOrNotFound(() =>
    getProjectTreasury(app, projectSlug, user?.id ?? null),
  );
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Treasury</h1>
      <p className="text-[var(--text-secondary)]">{project.name} credit balance. Credits are not withdrawable.</p>
      <p className="mt-4">{balanceMicro} µBUILD_CREDIT</p>
    </main>
  );
}
