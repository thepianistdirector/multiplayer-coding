import { createHash, createHmac, randomBytes } from 'node:crypto';
import { loadConfig } from '@multiplayer/config';
import { PLACEHOLDER_EMAIL_DOMAIN } from './constants.js';

/**
 * The synthetic address for a provider identity that exposes no verified email.
 *
 * Derived under the server secret rather than from the provider id directly.
 * The previous form, `gh-<providerUserId>@placeholder.invalid`, was guessable
 * from public data, and the seam-recovery lookup (resolve this address before
 * inserting, so a half-finished sign-in can be retried) turned that into a
 * takeover: pre-create the row and the victim's next no-email sign-in lands in
 * it. Recovery needs a deterministic address; it does not need a predictable
 * one, so the address is an HMAC and only this server can compute it.
 *
 * Rotating the secret orphans existing synthetic addresses. Ordinary sign-in is
 * unaffected because it keys on oauth_identities; only the rare mid-seam retry
 * depends on this, and it degrades to creating a fresh account.
 */
export function placeholderEmailFor(providerUserId: string): string {
  const digest = createHmac('sha256', loadConfig().localSessionSecret)
    .update(`github:${providerUserId}`)
    .digest('hex')
    .slice(0, 32);
  return `gh-${digest}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

export function randomToken(prefix: string): string {
  return `${prefix}_${randomBytes(32).toString('base64url')}`;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}
