import { safeNextPath } from '../components/tanduna/AuthContract';

/** Keep the user's project intent within the explicit, read-only return routes. */
export function authReturnPath(candidate: unknown): string | null {
  const path = safeNextPath(candidate);
  if (!path || path.length > 600) return null;
  if (/^\/projects\/[a-zA-Z0-9_-]+(?:\/settings)?$/.test(path)) return path;
  // A public quest page, so a visitor who signs in to claim it lands back on it.
  if (/^\/projects\/[a-zA-Z0-9_-]+\/(?:quests|tasks)\/(?!new$)[a-zA-Z0-9_-]+$/.test(path)) return path;
  return path === '/new' ? path : null;
}

export function authReturnEntry(
  entry: '/auth/sign-in' | '/auth/sign-up' | '/auth/onboarding',
  candidate: unknown,
): string {
  const next = authReturnPath(candidate);
  return next ? `${entry}?next=${encodeURIComponent(next)}` : entry;
}

export function afterAuthDestination(
  user: { usernameClaimedAt: number | null },
  candidate: unknown,
  fallback = '/me',
): string {
  const next = authReturnPath(candidate);
  if (user.usernameClaimedAt == null) return authReturnEntry('/auth/onboarding', next);
  return next ?? fallback;
}
