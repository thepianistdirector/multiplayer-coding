import { isDomainError } from '@multiplayer/domain';
import { configuredWebhookSecret } from '@multiplayer/config';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { collapseAuthErrorToResponse } from '../../../../../lib/not-found';
import {
  API_REQUEST_BODY_BYTES,
  RequestBodyError,
  readBoundedText,
} from '../../../../../lib/request-body';

export async function POST(request: Request) {
  if (!configuredWebhookSecret(process.env.GITHUB_WEBHOOK_SECRET)) {
    return Response.json({ error: { code: 'UNAVAILABLE', message: 'Webhook is not configured' } }, { status: 503 });
  }
  let raw: string;
  try {
    raw = await readBoundedText(request, API_REQUEST_BODY_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyError) {
      return Response.json(
        {
          error: {
            code: error.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_INPUT',
            message: error.status === 413 ? 'Request body is too large' : 'Invalid request body',
          },
        },
        { status: error.status },
      );
    }
    throw error;
  }
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  const deliveryId = request.headers.get('x-github-delivery') ?? '';
  const eventName = request.headers.get('x-github-event') ?? '';
  const app = await getApp();
  try {
    const event = await app.applyGitHubWebhook(signature, eventName, raw, deliveryId);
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
