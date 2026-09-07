import {
  CONTACT_WEBHOOK_BYTES,
  ContactEmailError,
  readContactBody,
  verifyContactEmailWebhook,
  type ContactEmailConfig,
  type ContactEmailService,
} from '@multiplayer/server';

/** Provider webhook: no user session/origin authority. Exact raw signature is checked before lazy DB/service initialization. */
export function createContactEmailHandler(dependencies: {
  config: () => ContactEmailConfig | null;
  getService: (config: ContactEmailConfig) => Promise<ContactEmailService>;
  clock?: () => number;
}) {
  const response = (status: number, state: string) =>
    Response.json({ status: state }, { status, headers: { 'Cache-Control': 'no-store' } });
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return response(405, 'invalid');
    let config: ContactEmailConfig | null;
    try {
      config = dependencies.config();
    } catch {
      return response(503, 'disabled');
    }
    if (!config) return response(503, 'disabled');
    if (
      request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
        'application/json' ||
      (request.headers.get('content-encoding') ?? 'identity') !== 'identity'
    )
      return response(415, 'invalid');
    const length = request.headers.get('content-length');
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > CONTACT_WEBHOOK_BYTES))
      return response(413, 'limit');
    try {
      const raw = await readContactBody(request.body, CONTACT_WEBHOOK_BYTES);
      const event = verifyContactEmailWebhook(
        raw,
        {
          id: request.headers.get('svix-id'),
          timestamp: request.headers.get('svix-timestamp'),
          signature: request.headers.get('svix-signature'),
        },
        config.webhookSecret,
        dependencies.clock?.() ?? Date.now(),
      );
      if (!event) return response(200, 'ignored');
      const service = await dependencies.getService(config);
      if (service.destination !== config.destination) throw new ContactEmailError('binding');
      await service.acceptVerified(event);
      // Provider acceptance and durable save, not recipient delivery confirmation.
      return response(200, 'forwarded');
    } catch (error) {
      if (error instanceof ContactEmailError) {
        if (error.code === 'signature') return response(401, 'invalid');
        if (error.code === 'invalid') return response(400, 'invalid');
        if (error.code === 'limit') return response(413, 'limit');
      }
      return response(503, 'unavailable');
    }
  };
}
