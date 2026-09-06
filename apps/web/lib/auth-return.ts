import { safeNextPath } from '../components/tanduna/AuthContract';

export const CONVERSATION_RETURN_COOKIE = 'td_conversation_return';

/** This flow returns only to a saved channel route, never an arbitrary destination. */
export function conversationReturnPath(candidate: unknown): string | null {
  const path = safeNextPath(candidate);
  return path && path.length <= 600 && /^\/p\/[a-zA-Z0-9_-]+\/channels\/[a-zA-Z0-9_-]+$/.test(path) ? path : null;
}

export function authReturnEntry(entry: '/auth/sign-in' | '/auth/sign-up' | '/auth/onboarding' | '/api/v1/auth/github', candidate: unknown): string {
  const next = conversationReturnPath(candidate);
  return next ? `${entry}?next=${encodeURIComponent(next)}` : entry;
}

export function afterAuthDestination(user: { usernameClaimedAt: number | null }, candidate: unknown, fallback = '/app'): string {
  const next = conversationReturnPath(candidate);
  if (user.usernameClaimedAt == null) return authReturnEntry('/auth/onboarding', next);
  return next ?? fallback;
}

export function conversationReturnCookie(header: string | null): string | null {
  const value = header?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${CONVERSATION_RETURN_COOKIE}=`))?.slice(CONVERSATION_RETURN_COOKIE.length + 1);
  if (!value) return null;
  try { return conversationReturnPath(decodeURIComponent(value)); } catch { return null; }
}
