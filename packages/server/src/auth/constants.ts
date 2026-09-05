export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const OAUTH_CLAIM_LEASE_MS = 30 * 1000;
/** Leaves ten seconds for claim release before a stale-lease takeover is possible. */
export const OAUTH_PROVIDER_EXCHANGE_TIMEOUT_MS = 20 * 1000;
export const OAUTH_COMPLETION_TTL_MS = 5 * 60 * 1000;
export const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;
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
 * Domain used for synthetic addresses when an OAuth provider exposes no verified
 * email. The local part is an HMAC under the server secret (see
 * placeholderEmailFor), so it cannot be derived from the provider login alone.
 *
 * Still never claimable through a user-facing sign-in path: the address is how a
 * no-email account is recovered after a failed attempt, so anyone able to create a
 * row holding one could wedge (or capture) the victim's provider sign-in. Guessing
 * is not the only way in — see the notes on database-credential reachability.
 */
export const PLACEHOLDER_EMAIL_DOMAIN = 'placeholder.invalid';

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
 * driver error (`22021`) to the caller, breaking the uniform response the
 * anti-oracle rule requires. CR/LF would become header injection the moment a
 * real mail transport is wired in, so they are refused at the same gate.
 */
export function isTransportSafeEmail(email: string): boolean {
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u001f\u007f]/.test(email) && email.length <= 320 && email.includes('@');
}
export const JOIN_LINK_TTL_MS = 30 * 24 * 3600 * 1000;

/**
 * Renders the two mails an auth token can travel in.
 *
 * Verification used to reuse the sign-in mail verbatim: same subject, same
 * /auth/magic-link/verify URL. A handler built to the spec calls completeMagicLink
 * for that path, which refuses verify-purpose tokens by design — so every
 * verification mail led to a 404 while a real link sat unused in the row. Five
 * reviewers reported it independently, all through the delivered mail rather than
 * the code, which is the argument for keeping the URL next to the copy.
 */
export function renderAuthMail(
  kind: 'sign_in' | 'verify',
  appUrl: string,
  rawToken: string,
): { subject: string; body: string } {
  if (kind === 'verify') {
    return {
      subject: 'Confirm your MULTIPLAYER email address',
      // Distinct path: this token is redeemed by completeEmailVerification, which
      // also requires a live session for the same account. Sending it to the sign-in
      // route would refuse it.
      body: `Confirm your email: ${appUrl}/auth/email/verify?token=${rawToken}`,
    };
  }
  return {
    subject: 'Sign in to MULTIPLAYER',
    body: `Sign in: ${appUrl}/auth/magic-link/verify?token=${rawToken}`,
  };
}
