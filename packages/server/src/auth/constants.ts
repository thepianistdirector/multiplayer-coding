export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
export const REAUTH_WINDOW_MS = 10 * 60 * 1000;
/**
 * Grace period after a refresh token is consumed during which a second
 * presentation of the *same* token is denied without revoking the session
 * family.
 *
 * Reuse detection exists to kill a stolen token's family. Two in-flight
 * refreshes of one token (two tabs, a retried request, a double submit) look
 * identical to a replay, and revoking on that race signed the user out of the
 * session the winning call had just rotated. Inside the grace window the loser
 * gets a plain failure and no tokens; outside it, the family is still revoked.
 */
export const REFRESH_REUSE_GRACE_MS = 10 * 1000;
export const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;
/**
 * Domain of the synthetic addresses that accounts without a verified email were
 * given by the former GitHub sign-in. Those rows still exist, so no one may
 * register an address in it.
 */
const PLACEHOLDER_EMAIL_DOMAIN = 'placeholder.invalid';

export function isPlaceholderEmail(email: string): boolean {
  return normalizeEmail(email).endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);
}

/**
 * The single canonical form of an address.
 *
 * Every write stores this and every lookup compares it. Previously three
 * near-copies existed (in-memory, pg/auth, pg/social), none of which trimmed,
 * and storage was canonicalized without the password-login lookups following.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailsEqual(left: string, right: string): boolean {
  return normalizeEmail(left) === normalizeEmail(right);
}

/**
 * Rejects addresses that cannot be stored or transmitted safely.
 *
 * A NUL byte reached Postgres as an invalid UTF-8 sequence and surfaced the raw
 * driver error (`22021`) to the caller. CR/LF would become header injection in a
 * mail transport, so they are refused at the same gate.
 */
export function isTransportSafeEmail(email: string): boolean {
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u001f\u007f]/.test(email) && email.length <= 320 && email.includes('@');
}
