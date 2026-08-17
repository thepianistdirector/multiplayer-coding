import { DomainError } from '@multiplayer/domain';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { collapseAuthErrorToResponse } from '../../../../../lib/not-found';

export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  const deliveryId = request.headers.get('x-github-delivery') ?? '';
  const eventName = request.headers.get('x-github-event') ?? '';
  const app = await getApp();
  try {
    const event = app.applyGitHubWebhook(signature, eventName, raw, deliveryId);
    await saveApp(app);
    return Response.json({ ok: true, event });
  } catch (error) {
    const collapsed = collapseAuthErrorToResponse(error);
    if (collapsed) return collapsed;
    if (error instanceof DomainError) {
      const status = error.code === 'INVALID_INPUT' ? 400 : 401;
      return Response.json({ error: { code: error.code, message: error.message } }, { status });
    }
    throw error;
  }
}
