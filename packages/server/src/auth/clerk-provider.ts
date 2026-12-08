import { createHash } from 'node:crypto';
import { DomainError } from '@multiplayer/domain';
import { isTransportSafeEmail, normalizeEmail } from './constants.js';
import { supabaseAppUserId, type SupabaseVerifiedIdentity } from './supabase-provider.js';

// Clerk user and session ids are case-sensitive base62 after a fixed prefix.
const CLERK_USER_ID = /^user_[A-Za-z0-9]{1,64}$/;
const CLERK_SESSION_ID = /^sess_[A-Za-z0-9]{1,64}$/;

export function clerkAppUserId(subject: string): string {
  if (!CLERK_USER_ID.test(subject))
    throw new DomainError('UNAUTHORIZED', 'Clerk user identity is invalid');
  return `usr_clerk_${subject}`;
}

export function isClerkSessionId(value: unknown): value is string {
  return typeof value === 'string' && CLERK_SESSION_ID.test(value);
}

/** The app user id an identity signs into, whichever provider verified it. */
export function identityAppUserId(identity: SupabaseVerifiedIdentity): string {
  return identity.provider === 'clerk'
    ? clerkAppUserId(identity.subject)
    : supabaseAppUserId(identity.subject);
}

/** An app session minted from Clerk must name the Clerk session behind it, so Clerk can end it. */
export function requireExternalSession(identity: SupabaseVerifiedIdentity): void {
  if (identity.provider !== 'clerk') return;
  if (!identity.externalSessionId || identity.externalSessionId.length > 200) {
    throw new DomainError('UNAUTHORIZED', 'The Clerk session is missing');
  }
}

/**
 * The pending username suffix of a new account. Clerk ids carry upper case, and usernames are shown
 * and looked up in lower case, so those are hashed instead of truncated.
 */
export function pendingUsernameSuffix(userId: string): string {
  if (userId.startsWith('usr_clerk_'))
    return createHash('sha256').update(userId).digest('hex').slice(0, 12);
  return userId.replace(/^usr_/, '').slice(-12);
}

export function externalRevocationTarget(input: {
  provider: 'clerk';
  externalSessionId?: string;
  userSubject?: string;
}):
  | { externalSessionId: string; userId: null; externalUserId: null }
  | { externalSessionId: null; userId: string; externalUserId: string } {
  const hasSession =
    typeof input.externalSessionId === 'string' && input.externalSessionId.length > 0;
  const hasUser = typeof input.userSubject === 'string' && input.userSubject.length > 0;
  if (input.provider !== 'clerk' || hasSession === hasUser) {
    throw new DomainError('INVALID_INPUT', 'Name exactly one Clerk session or Clerk user');
  }
  if (hasSession) {
    if (input.externalSessionId!.length > 200)
      throw new DomainError('INVALID_INPUT', 'Clerk session id is invalid');
    return { externalSessionId: input.externalSessionId!, userId: null, externalUserId: null };
  }
  return { externalSessionId: null, userId: clerkAppUserId(input.userSubject!), externalUserId: input.userSubject! };
}

interface RawClerkEmail {
  id?: unknown;
  email_address?: unknown;
  emailAddress?: unknown;
  verification?: { status?: unknown } | null;
}

interface RawClerkUser {
  id?: unknown;
  primary_email_address_id?: unknown;
  primaryEmailAddressId?: unknown;
  email_addresses?: unknown;
  emailAddresses?: unknown;
  first_name?: unknown;
  firstName?: unknown;
  last_name?: unknown;
  lastName?: unknown;
  username?: unknown;
  external_accounts?: unknown;
  externalAccounts?: unknown;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Builds the verified identity from a Clerk Backend API user and the id of the Clerk session whose
 * token was verified. Only a primary address Clerk has verified is accepted.
 */
/** Omit the session id for a bearer (OAuth) actor, which never mints an app session. */
export function clerkVerifiedIdentity(
  raw: unknown,
  externalSessionId?: string,
  at = Date.now(),
): SupabaseVerifiedIdentity {
  const user = (raw != null && typeof raw === 'object' ? raw : {}) as RawClerkUser;
  const subject = typeof user.id === 'string' ? user.id : '';
  clerkAppUserId(subject);
  if (externalSessionId !== undefined && !isClerkSessionId(externalSessionId)) {
    throw new DomainError('UNAUTHORIZED', 'The Clerk session is missing');
  }
  const primaryId = text(user.primary_email_address_id) ?? text(user.primaryEmailAddressId);
  const addresses = (
    Array.isArray(user.email_addresses)
      ? user.email_addresses
      : Array.isArray(user.emailAddresses)
        ? user.emailAddresses
        : []
  ) as RawClerkEmail[];
  const primary = addresses.find((item) => item && item.id === primaryId);
  const email = normalizeEmail(text(primary?.email_address) ?? text(primary?.emailAddress) ?? '');
  if (!primary || primary.verification?.status !== 'verified' || !isTransportSafeEmail(email)) {
    throw new DomainError('UNAUTHORIZED', 'Email confirmation is required');
  }
  const first = text(user.first_name) ?? text(user.firstName);
  const last = text(user.last_name) ?? text(user.lastName);
  const displayName =
    [first, last].filter(Boolean).join(' ') ||
    text(user.username) ||
    email.split('@')[0] ||
    'Tanduna member';
  const accounts = (
    Array.isArray(user.external_accounts)
      ? user.external_accounts
      : Array.isArray(user.externalAccounts)
        ? user.externalAccounts
        : []
  ) as Array<{ provider?: unknown }>;
  const viaGitHub = accounts.some(
    (item) => typeof item?.provider === 'string' && item.provider.includes('github'),
  );
  return {
    provider: 'clerk',
    subject,
    email,
    displayName: displayName.slice(0, 120),
    source: viaGitHub ? 'github' : 'email',
    verifiedAt: at,
    ...(externalSessionId !== undefined ? { externalSessionId } : {}),
  };
}
