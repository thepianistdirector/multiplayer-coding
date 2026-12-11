import { isDomainError } from '@multiplayer/domain';
import { configuredWebhookSecret } from '@multiplayer/config';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { collapseAuthErrorToResponse } from '../../../../../lib/not-found';
import { clearPublicReadCache } from '../../../../../lib/public-read-cache';

export async function POST(request: Request) {
  if (!configuredWebhookSecret(process.env.GITHUB_WEBHOOK_SECRET)) {
    return Response.json({ error: { code: 'UNAVAILABLE', message: 'Webhook is not configured' } }, { status: 503 });
  }
  const raw = await request.text();
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  const deliveryId = request.headers.get('x-github-delivery') ?? '';
  const eventName = request.headers.get('x-github-event') ?? '';
  const app = await getApp();
  try {
    const event = await app.applyGitHubWebhook(signature, eventName, raw, deliveryId);
    // Each verified delivery also finishes a few Gauntlet runs a crash or outage left behind (the scheduled
    // /api/v1/gauntlet/reconcile covers quiet repositories).
    // They are returned too, so GitHub's delivery log shows which delivery published a verdict that had failed.
    const reconciled = await app.reconcileGauntlet(5);
    await saveApp(app);
    // Recording a merge closes the quest and can unlock others.
    if (event.gauntlet.length || reconciled.length) clearPublicReadCache();
    return Response.json({ ok: true, event, reconciled });
  } catch (error) {
    const collapsed = collapseAuthErrorToResponse(error);
    if (collapsed) return collapsed;
    if (isDomainError(error)) {
      const status = error.code === 'INVALID_INPUT' ? 400 : 401;
      return Response.json({ error: { code: error.code, message: error.message } }, { status });
    }
    throw error;
  }
}
