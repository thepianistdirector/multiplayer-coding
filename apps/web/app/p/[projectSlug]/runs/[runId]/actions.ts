'use server';

import { executeSimulatedRun } from '@multiplayer/runner-protocol';
import { requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound, loadOrNotFoundAsync } from '../../../../../lib/not-found';
import { getRunExecution } from '../../../../../lib/scoped';

export async function cancelRun(formData: FormData): Promise<void> {
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const runId = String(formData.get('runId'));
  await loadOrNotFound(async () => {
    await app.getScopedRun(slug, runId, user.id);
    await app.cancelRun(user.id, runId);
  });
  await saveApp(app);
}

export async function startSim(formData: FormData): Promise<void> {
  const user = await requireActor();
  const app = await getApp();
  const runId = String(formData.get('runId'));
  const slug = String(formData.get('slug'));
  const { run, lease, manifest } = await loadOrNotFound(() => getRunExecution(app, slug, runId, user.id));
  if (!lease || !manifest) return;
  const token = String(formData.get('token') ?? '');
  await loadOrNotFoundAsync(async () => {
    if (token) {
      await executeSimulatedRun(app, {
        runnerId: run.runnerId,
        token,
        manifest: manifest.manifest,
        digest: manifest.digest,
      });
    } else if (run.status === 'LEASED' || run.status === 'STARTING' || run.status === 'RUNNING') {
      await app.markRunRunning(run.id);
      await app.completeSimulatedRun(run.id);
    }
  });
  await saveApp(app);
}
