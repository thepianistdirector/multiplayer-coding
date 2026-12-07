import { createHash, timingSafeEqual } from 'node:crypto';
import { getApp, saveApp } from '../../../../../lib/app-instance';

/**
 * Scheduled Gauntlet recovery. A scheduler calls this with `Authorization: Bearer
 * <GAUNTLET_RECONCILE_SECRET>` so a check whose publish failed (GitHub outage, crash)
 * is finished without waiting for the repository's next webhook delivery.
 */
const MIN_SECRET_LENGTH = 32;
const RECONCILE_LIMIT = 25;

function configuredSecret(): string | undefined {
  const value = process.env.GAUNTLET_RECONCILE_SECRET?.trim();
  return value && value.length >= MIN_SECRET_LENGTH ? value : undefined;
}

/** Compares digests so neither the length nor the content of the secret leaks through timing. */
function matches(presented: string, secret: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(presented), digest(secret));
}

export async function POST(request: Request) {
  const secret = configuredSecret();
  if (!secret) {
    return Response.json({ error: { code: 'UNAVAILABLE', message: 'Reconcile is not configured' } }, { status: 503 });
  }
  const header = request.headers.get('authorization') ?? '';
  const presented = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (!presented || !matches(presented, secret)) {
    return Response.json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid reconcile credentials' } }, { status: 401 });
  }
  const app = await getApp();
  const reconciled = await app.reconcileGauntlet(RECONCILE_LIMIT);
  await saveApp(app);
  return Response.json({ ok: true, reconciled });
}
