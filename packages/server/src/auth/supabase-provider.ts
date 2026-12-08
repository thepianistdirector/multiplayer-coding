import { DomainError } from '@multiplayer/domain';
import { isTransportSafeEmail, normalizeEmail } from './constants.js';

export interface SupabaseVerifiedIdentity {
  /** Omitted means Supabase. Clerk identities also carry the Clerk session they came from. */
  provider?: 'supabase' | 'clerk';
  subject: string;
  email: string;
  displayName: string;
  source: string;
  verifiedAt: number;
  /** Clerk only: the Clerk session id; its end (webhook) revokes the app session. */
  externalSessionId?: string;
}

export interface SupabaseAuthSession {
  accessToken: string;
  refreshToken: string;
  identity: SupabaseVerifiedIdentity;
}

export interface SupabaseSignUpResult {
  confirmationRequired: boolean;
  session: SupabaseAuthSession | null;
}

export interface SupabaseAuthClient {
  signUp(input: { email: string; password: string; redirectTo: string }): Promise<SupabaseSignUpResult>;
  signInWithPassword(email: string, password: string): Promise<SupabaseAuthSession>;
  requestPasswordRecovery(email: string, redirectTo: string): Promise<void>;
  updatePassword(accessToken: string, password: string): Promise<void>;
  verifyAccessToken(accessToken: string): Promise<SupabaseVerifiedIdentity>;
  githubAuthorizeUrl(redirectTo: string): string;
}

export interface SupabaseAuthClientOptions {
  url: string;
  publishableKey: string;
  fetch?: typeof fetch;
}

interface RawSupabaseUser {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
  confirmed_at?: unknown;
  app_metadata?: unknown;
  user_metadata?: unknown;
}

interface RawTokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
}

function normalizedBaseUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('SUPABASE_URL must be an absolute HTTPS URL');
  }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('SUPABASE_URL must be an absolute HTTPS URL');
  }
  return parsed.href.replace(/\/+$/, '');
}

function record(value: unknown): Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function verifiedIdentity(value: unknown): SupabaseVerifiedIdentity {
  const user = record(value) as RawSupabaseUser;
  const subject = typeof user.id === 'string' ? user.id.trim().toLowerCase() : '';
  const email = normalizeEmail(typeof user.email === 'string' ? user.email : '');
  const verified = user.email_confirmed_at;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(subject)) {
    throw new DomainError('UNAUTHORIZED', 'Supabase user identity is invalid');
  }
  if (!isTransportSafeEmail(email) || typeof verified !== 'string') {
    throw new DomainError('UNAUTHORIZED', 'Email confirmation is required');
  }
  const verifiedAt = Date.parse(verified);
  if (!Number.isFinite(verifiedAt)) {
    throw new DomainError('UNAUTHORIZED', 'Email confirmation is required');
  }
  const appMetadata = record(user.app_metadata);
  const userMetadata = record(user.user_metadata);
  const displayNameCandidates = [userMetadata.full_name, userMetadata.name, userMetadata.user_name];
  const displayName =
    displayNameCandidates.find((item): item is string => typeof item === 'string' && item.trim().length > 0)?.trim() ??
    email.split('@')[0] ??
    'Tanduna member';
  return {
    subject,
    email,
    displayName: displayName.slice(0, 120),
    source: typeof appMetadata.provider === 'string' ? appMetadata.provider : 'email',
    verifiedAt,
  };
}

function providerError(status: number, value: unknown): DomainError {
  const body = record(value);
  const message =
    typeof body.msg === 'string'
      ? body.msg
      : typeof body.message === 'string'
        ? body.message
        : 'Authentication request failed';
  if (status === 429) return new DomainError('PROVIDER_LIMIT', message);
  if (status === 401 || status === 403) return new DomainError('UNAUTHORIZED', message);
  if (status >= 400 && status < 500) return new DomainError('INVALID_INPUT', message);
  return new DomainError('INVALID_STATE', 'Authentication provider is unavailable');
}

export function createSupabaseAuthClient(options: SupabaseAuthClientOptions): SupabaseAuthClient {
  const baseUrl = normalizedBaseUrl(options.url);
  const publishableKey = options.publishableKey.trim();
  if (!publishableKey) throw new Error('SUPABASE_PUBLISHABLE_KEY is required');
  const request = options.fetch ?? fetch;

  async function call(path: string, init: RequestInit, accessToken?: string): Promise<unknown> {
    const response = await request(`${baseUrl}/auth/v1${path}`, {
      ...init,
      headers: {
        apikey: publishableKey,
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...init.headers,
      },
      cache: 'no-store',
    });
    const contentType = response.headers.get('content-type') ?? '';
    const body = contentType.includes('application/json') ? await response.json() : null;
    if (!response.ok) throw providerError(response.status, body);
    return body;
  }

  async function verifyAccessToken(accessToken: string): Promise<SupabaseVerifiedIdentity> {
    if (!accessToken.trim()) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
    return verifiedIdentity(await call('/user', { method: 'GET' }, accessToken));
  }

  async function sessionFrom(value: unknown): Promise<SupabaseAuthSession> {
    const raw = record(value) as RawTokenResponse;
    if (typeof raw.access_token !== 'string' || typeof raw.refresh_token !== 'string') {
      throw new DomainError('INVALID_STATE', 'Authentication provider returned no session');
    }
    return {
      accessToken: raw.access_token,
      refreshToken: raw.refresh_token,
      identity: await verifyAccessToken(raw.access_token),
    };
  }

  return {
    async signUp(input) {
      const redirect = new URL(input.redirectTo);
      const raw = await call(`/signup?redirect_to=${encodeURIComponent(redirect.href)}`, {
        method: 'POST',
        body: JSON.stringify({ email: input.email, password: input.password }),
      });
      const body = record(raw);
      if (typeof body.access_token === 'string') {
        return { confirmationRequired: false, session: await sessionFrom(body) };
      }
      return { confirmationRequired: true, session: null };
    },
    async signInWithPassword(email, password) {
      return sessionFrom(
        await call('/token?grant_type=password', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        }),
      );
    },
    async requestPasswordRecovery(email, redirectTo) {
      const redirect = new URL(redirectTo);
      await call(`/recover?redirect_to=${encodeURIComponent(redirect.href)}`, {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
    },
    async updatePassword(accessToken, password) {
      await call(
        '/user',
        { method: 'PUT', body: JSON.stringify({ password }) },
        accessToken,
      );
    },
    verifyAccessToken,
    githubAuthorizeUrl(redirectTo) {
      const redirect = new URL(redirectTo);
      const url = new URL(`${baseUrl}/auth/v1/authorize`);
      url.searchParams.set('provider', 'github');
      url.searchParams.set('redirect_to', redirect.href);
      return url.href;
    },
  };
}

export function supabaseAppUserId(subject: string): string {
  const normalized = subject.trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)) {
    throw new DomainError('UNAUTHORIZED', 'Supabase user identity is invalid');
  }
  return `usr_supabase_${normalized.replaceAll('-', '')}`;
}
