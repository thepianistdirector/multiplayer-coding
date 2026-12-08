/**
 * Auth interaction contract shared by the sign-in, sign-up, recovery, callback
 * and onboarding screens.
 *
 * This file holds the endpoint paths, the outcome vocabulary the forms render,
 * and the one function that turns an HTTP response into an outcome. Nothing here
 * supplies identity or roles; the server decides who the person is and where
 * they go next. The forms carry only what a person typed and show the server's
 * answer honestly.
 *
 * Final backend contract (implemented and reviewed by the backend owner):
 * - POST sign-in    JSON {email, password}
 *                   -> 200 {status:'signed_in', user, redirectTo:'/auth/onboarding'|'/app'};
 *                      the server sets the session cookie. A plain form POST in local
 *                      mode still answers 303 as before.
 * - POST sign-up    JSON {email, password}
 *                   -> 202 {status:'confirmation_required'} when the email must be
 *                      confirmed, otherwise the signed_in result above.
 * - GET  github     -> redirects through the configured GitHub provider.
 * - POST callback   JSON {accessToken} previews the verified account without a cookie.
 *                   {accessToken, confirmAccount:'true'} or {accessToken, newPassword}
 *                   -> signed_in result + cookie. refreshToken is not used.
 *                      newPassword is sent only after a person types and confirms it
 *                      on the recovery form; never otherwise.
 * - POST recover    JSON {email} -> 202 {status:'recovery_requested'}. The email
 *                      link returns to /auth/callback with fragment type=recovery
 *                      and access_token.
 * - POST onboarding JSON {username} -> 200 {status:'ready', user, redirectTo:'/app'}.
 *
 * Paths live in one constant so a reviewer can see exactly which server routes
 * the screens depend on.
 */

export const AUTH_ENDPOINTS = {
  signIn: '/api/v1/auth/sign-in',
  signUp: '/api/v1/auth/sign-up',
  recover: '/api/v1/auth/recover',
  github: '/api/v1/auth/github',
  callback: '/api/v1/auth/callback',
  onboarding: '/api/v1/auth/onboarding',
} as const;

/** Where a person lands when the server answers success without naming a path. */
export const DEFAULT_AFTER_AUTH = '/app';

export type AuthMode = 'local' | 'supabase' | 'clerk';

export type AuthErrorCode =
  | 'invalid_input'
  /** Email/password sign-in only: the pair does not match an account. */
  | 'invalid_credentials'
  /** A link's token was rejected: expired, already used or not issued for this server. */
  | 'invalid_link'
  /** The session behind a signed-in request has ended. */
  | 'session_expired'
  | 'account_exists'
  | 'username_taken'
  | 'rate_limited'
  | 'refused'
  | 'unavailable'
  | 'server_error'
  | 'transport'
  | 'unexpected';

/**
 * Codes after which the server may have completed the write before the answer
 * was lost. Screens word these as unknown outcomes and point to a way to find
 * out, never as "nothing changed".
 */
export function isUncertainOutcome(code: AuthErrorCode): boolean {
  return code === 'transport' || code === 'server_error' || code === 'unexpected';
}

export type AuthOutcome =
  | { kind: 'account_confirmation_required'; email: string }
  /** The server accepted and told the browser where to go. */
  | { kind: 'navigate'; to: string }
  /** Sign-up accepted; the account is not usable until an email link is opened. */
  | { kind: 'confirmation_required' }
  /** Neutral acceptance (recovery): the server does not say whether an account exists. */
  | { kind: 'accepted' }
  | { kind: 'error'; code: AuthErrorCode; message: string; retryAfterSec: number | null };

/**
 * `callback` is the automatic token submission after a GitHub or confirmation
 * link; `recovery` is the same endpoint carrying a new password after a
 * recovery link. They fail differently and are worded differently.
 */
export type AuthFlow = 'sign_in' | 'sign_up' | 'recover' | 'callback' | 'recovery' | 'onboarding';

/** A relative, same-site path the browser may be sent to. Anything else falls back. */
export function safeNextPath(candidate: unknown): string | null {
  if (typeof candidate !== 'string') return null;
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) return null;
  return candidate;
}

/**
 * A `fetch` that followed a redirect reports the final URL. Only a same-origin
 * URL is used; a foreign one falls back to the default destination.
 */
export function sameOriginUrl(url: string, origin: string): string | null {
  try {
    const parsed = new URL(url, origin);
    if (parsed.origin !== origin) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

type ErrorBody = { error?: { code?: unknown; message?: unknown }; code?: unknown; message?: unknown };

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) return null;
  try {
    const parsed: unknown = await response.json();
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function serverMessage(body: Record<string, unknown> | null): { code: string | null; message: string | null } {
  if (!body) return { code: null, message: null };
  const typed = body as ErrorBody;
  const nested = typed.error && typeof typed.error === 'object' ? typed.error : null;
  const code = nested && typeof nested.code === 'string' ? nested.code : typeof typed.code === 'string' ? typed.code : null;
  const message =
    nested && typeof nested.message === 'string'
      ? nested.message
      : typeof typed.message === 'string'
        ? typed.message
        : null;
  return { code, message };
}

function retryAfterSeconds(response: Response): number | null {
  const raw = response.headers.get('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const at = Date.parse(raw);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/**
 * What to do next when the server's answer was lost or was an internal failure.
 * The write may or may not have happened, so each flow names the way to find out
 * rather than a blind retry. A password is never re-sent automatically.
 */
function uncertainNextStep(flow: AuthFlow): string {
  switch (flow) {
    case 'recovery':
      return 'Your new password may or may not have been saved. Try signing in with the new password; if that does not work, request another reset link.';
    case 'sign_up':
      return 'The account may or may not have been created. Check your email for a confirmation link; if nothing arrives in a few minutes, try again, and an existing account will be reported.';
    case 'onboarding':
      return 'The username may or may not have been saved. Reload this page: if it was saved, your first steps appear; if not, choose again.';
    case 'callback':
      return 'The sign-in may or may not have completed. Try opening your home; if you are not signed in there, start again from the sign-in page.';
    case 'recover':
      return 'The request may or may not have been sent. Give the email a few minutes; if nothing arrives, request the link again.';
    case 'sign_in':
    default:
      return 'Check your connection and try again.';
  }
}

/** Product wording for each failure, by flow. Server text is used only when it is meant for people. */
export function errorWording(flow: AuthFlow, code: AuthErrorCode, retryAfterSec: number | null): string {
  switch (code) {
    case 'invalid_credentials':
      return 'That email and password do not match an account. Check both and try again.';
    case 'invalid_link':
      return flow === 'recovery'
        ? 'This recovery link is no longer valid. It may have expired or already been used. Request a new one and open the newest email.'
        : 'This sign-in link is no longer valid. Links work once and for a limited time. Start again from GitHub, or request a new email by signing in or creating the account again.';
    case 'session_expired':
      return 'Your sign-in has ended. Sign in again, then come back to this step.';
    case 'account_exists':
      return 'An account with this email already exists. Sign in instead, or reset the password if you have lost it.';
    case 'username_taken':
      return 'That username is taken or reserved. Choose another; what you typed is kept below.';
    case 'rate_limited':
      return retryAfterSec !== null && retryAfterSec > 0
        ? `Too many attempts. You can try again in ${retryAfterSec} ${retryAfterSec === 1 ? 'second' : 'seconds'}.`
        : 'Too many attempts. Wait a moment and try again.';
    case 'refused':
      return 'The server refused this request. Reload the page and try again from tanduna.com.';
    case 'unavailable':
      return flow === 'sign_up'
        ? 'Account creation is not available on this server yet.'
        : flow === 'recover'
          ? 'Password recovery is not available on this server yet.'
          : flow === 'callback' || flow === 'recovery'
            ? 'This server cannot complete sign-in links yet.'
            : flow === 'onboarding'
              ? 'Username setup is not available on this server yet.'
              : 'Sign-in is not available on this server right now.';
    case 'server_error':
      return `The server could not finish. ${uncertainNextStep(flow)}`;
    case 'transport':
      return `The connection failed before the server answered. ${uncertainNextStep(flow)}`;
    case 'invalid_input':
      return flow === 'onboarding'
        ? `Usernames use 3 to 24 characters: lowercase letters, numbers and underscores, starting with a letter. For example ${USERNAME_EXAMPLE}.`
        : flow === 'recovery'
          ? 'The server did not accept that password. Choose a different one and try again.'
          : 'Check the details you entered and try again.';
    case 'unexpected':
    default:
      return `Something unexpected came back from the server. ${uncertainNextStep(flow)}`;
  }
}

/**
 * Turns the HTTP answer to an auth request into an outcome the screen can
 * render. Success is never assumed: only a redirect, an explicit next path, or
 * an explicit acceptance status counts.
 */
export async function readAuthResponse(flow: AuthFlow, response: Response, origin: string): Promise<AuthOutcome> {
  if (response.redirected) {
    return { kind: 'navigate', to: sameOriginUrl(response.url, origin) ?? DEFAULT_AFTER_AUTH };
  }
  const body = await readJson(response);
  const { code, message } = serverMessage(body);
  const status = response.status;
  const declared = typeof body?.status === 'string' ? body.status : null;
  const destination = safeNextPath(body?.redirectTo) ?? safeNextPath(body?.next) ?? safeNextPath(body?.location);

  if (status === 202) {
    if (declared === 'recovery_requested' || flow === 'recover') return { kind: 'accepted' };
    if (declared === 'signed_in' || declared === 'ready') return { kind: 'navigate', to: destination ?? DEFAULT_AFTER_AUTH };
    return { kind: 'confirmation_required' };
  }
  if (status >= 200 && status < 300) {
    if (flow === 'callback' && declared === 'account_confirmation_required' && typeof body?.email === 'string') {
      return { kind: 'account_confirmation_required', email: body.email };
    }
    if (declared === 'confirmation_required') return { kind: 'confirmation_required' };
    if (declared === 'recovery_requested' || flow === 'recover') return { kind: 'accepted' };
    return { kind: 'navigate', to: destination ?? DEFAULT_AFTER_AUTH };
  }

  let errorCode: AuthErrorCode;
  // 401 means something different per flow: a wrong pair, a rejected link token, or an ended session.
  if (status === 401) {
    errorCode =
      flow === 'sign_in'
        ? 'invalid_credentials'
        : flow === 'callback' || flow === 'recovery'
          ? 'invalid_link'
          : flow === 'onboarding'
            ? 'session_expired'
            : 'refused';
  } else if (status === 409) errorCode = conflictCode(flow);
  else if (status === 429) errorCode = 'rate_limited';
  else if (status === 403) errorCode = 'refused';
  else if (status === 404 || status === 405 || status === 501) errorCode = 'unavailable';
  else if (status === 400 || status === 422) errorCode = 'invalid_input';
  else if (status >= 500) errorCode = 'server_error';
  else errorCode = 'unexpected';

  if (code === 'RATE_LIMITED') errorCode = 'rate_limited';
  if (code === 'UNAUTHORIZED' && flow === 'sign_in') errorCode = 'invalid_credentials';
  if (code === 'CONFLICT') errorCode = conflictCode(flow);

  const retryAfterSec = errorCode === 'rate_limited' ? retryAfterSeconds(response) : null;
  // A server message is shown for input problems, where it names the field; other
  // codes use product wording so internal phrases never reach the screen.
  const text =
    errorCode === 'invalid_input' && message && message.length <= 200
      ? message
      : errorWording(flow, errorCode, retryAfterSec);
  return { kind: 'error', code: errorCode, message: text, retryAfterSec };
}

function conflictCode(flow: AuthFlow): AuthErrorCode {
  if (flow === 'onboarding') return 'username_taken';
  if (flow === 'sign_up') return 'account_exists';
  return 'unexpected';
}

/** POST a JSON body to an auth endpoint and read the outcome. Never throws for HTTP results. */
export async function postAuth(flow: AuthFlow, endpoint: string, body: Record<string, string>): Promise<AuthOutcome> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { kind: 'error', code: 'transport', message: errorWording(flow, 'transport', null), retryAfterSec: null };
  }
  return readAuthResponse(flow, response, window.location.origin);
}

/* Callback URL reading --------------------------------------------------------- */

export type CallbackParams =
  /** The link returned an access token; `type` says which email flow issued it, when known. */
  | { kind: 'tokens'; accessToken: string; type: string | null }
  /** The link carried an exchange code this screen cannot complete on its own. */
  | { kind: 'code'; code: string }
  /** The provider or link reported a problem. */
  | { kind: 'failed'; expired: boolean; description: string | null }
  /** Nothing to complete. */
  | { kind: 'empty' };

/**
 * Reads what a provider or email link handed back. The configured server
 * authorization uses the implicit fragment: tokens or an error arrive after `#`.
 * A `?code=` exchange is recognised only to say it is unsupported. Nothing is
 * invented when neither is present.
 */
export function readCallbackParams(search: string, hash: string): CallbackParams {
  const fragment = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const pick = (name: string) => fragment.get(name) ?? query.get(name);

  const error = pick('error');
  const errorCode = pick('error_code');
  const description = pick('error_description');
  if (error || errorCode) {
    const text = `${errorCode ?? ''} ${description ?? ''} ${error ?? ''}`.toLowerCase();
    return {
      kind: 'failed',
      expired: text.includes('expired') || text.includes('otp_expired') || text.includes('invalid') || text.includes('used'),
      description,
    };
  }
  const accessToken = pick('access_token');
  if (accessToken) return { kind: 'tokens', accessToken, type: pick('type') };
  const code = pick('code');
  if (code) return { kind: 'code', code };
  return { kind: 'empty' };
}

/* Light client-side checks ------------------------------------------------------- */

/** Enough to catch an empty or obviously malformed address before a round trip; the server decides the rest. */
export function emailProblem(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Enter your email address.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'Enter a complete email address, like name@example.com.';
  return null;
}

export function passwordProblem(password: string, purpose: 'sign_in' | 'sign_up' | 'recovery'): string | null {
  if (!password) {
    return purpose === 'sign_in' ? 'Enter your password.' : purpose === 'sign_up' ? 'Choose a password.' : 'Choose a new password.';
  }
  return null;
}

/** The repeated password must match exactly; nothing is trimmed. */
export function passwordConfirmProblem(password: string, confirmation: string): string | null {
  if (!confirmation) return 'Type the new password again.';
  if (confirmation !== password) return 'The two passwords do not match.';
  return null;
}

/**
 * Mirrors `isValidUsername` in packages/domain/src/reserved-usernames.ts:
 * lowercase, starts with a letter, then letters, digits or underscores, 3 to 24
 * characters in all. Reserved names are the server's decision and come back as
 * a conflict.
 */
export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,23}$/;
export const USERNAME_EXAMPLE = 'maria_ortiz';
export const USERNAME_MAX = 24;

/** Lowercased and trimmed, the way the server normalises it before checking. */
export function normalizeUsernameInput(username: string): string {
  return username.trim().toLowerCase();
}

export function usernameProblem(username: string): string | null {
  const normalized = normalizeUsernameInput(username);
  if (!normalized) return 'Choose a username.';
  if (normalized.length < 3) return 'Use at least 3 characters.';
  if (normalized.length > USERNAME_MAX) return `Use at most ${USERNAME_MAX} characters.`;
  if (!/^[a-z]/.test(normalized)) return 'Start with a letter.';
  if (normalized.includes('-')) return 'Hyphens are not allowed; use an underscore instead, like maria_ortiz.';
  if (!USERNAME_PATTERN.test(normalized)) {
    return 'Use lowercase letters, numbers and underscores only.';
  }
  return null;
}
