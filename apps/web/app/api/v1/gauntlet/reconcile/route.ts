import { createHash, timingSafeEqual } from 'node:crypto';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { clearPublicReadCache } from '../../../../../lib/public-read-cache';

/**
 * The scheduled upkeep. A scheduler calls this with `Authorization: Bearer
 * <GAUNTLET_RECONCILE_SECRET>`: it finishes a Gauntlet check whose publish failed (GitHub
 * outage, crash) without waiting for the next webhook delivery, and ends expired claims.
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
  const releasedClaims = await app.releaseExpiredClaims();
  await saveApp(app);
  if (releasedClaims || reconciled.length) clearPublicReadCache();
  return Response.json({ ok: true, reconciled, releasedClaims });
}
