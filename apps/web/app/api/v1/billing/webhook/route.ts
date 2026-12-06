import { isDomainError } from '@multiplayer/domain';
import { configuredWebhookSecret } from '@multiplayer/config';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { collapseAuthErrorToResponse } from '../../../../../lib/not-found';

export async function POST(request: Request) {
  if (!configuredWebhookSecret(process.env.LEMONSQUEEZY_WEBHOOK_SECRET)) {
    return Response.json({ error: { code: 'UNAVAILABLE', message: 'Webhook is not configured' } }, { status: 503 });
  }
  const raw = await request.text();
  const signature = request.headers.get('x-signature') ?? '';
  const app = await getApp();
  try {
    const event = await app.applyBillingWebhook(signature, raw);
    await saveApp(app);
    return Response.json({ ok: true, event });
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
