/**
 * Auth interaction contract shared by the local sign-in and username screens
 * (Clerk renders its own sign-in and sign-up).
 *
 * This file holds the endpoint paths, the outcome vocabulary the forms render,
 * and the one function that turns an HTTP response into an outcome. Nothing here
 * supplies identity or roles; the server decides who the person is and where
 * they go next. The forms carry only what a person typed and show the server's
 * answer honestly.
 *
 * - POST sign-in    JSON {email, password}, local mode only
 *                   -> 200 {status:'signed_in', user, redirectTo:'/auth/onboarding'|'/app'};
 *                      the server sets the session cookie. A plain form POST answers 303.
 * - POST onboarding JSON {username} -> 200 {status:'ready', user, redirectTo:'/app'}.
 */

export const AUTH_ENDPOINTS = {
  signIn: '/api/v1/auth/sign-in',
  onboarding: '/api/v1/auth/onboarding',
} as const;

/** Where a person lands when the server answers success without naming a path. */
export const DEFAULT_AFTER_AUTH = '/app';

export type AuthMode = 'local' | 'clerk';

export type AuthErrorCode =
  | 'invalid_input'
  /** Email/password sign-in only: the pair does not match an account. */
  | 'invalid_credentials'
  /** The session behind a signed-in request has ended. */
  | 'session_expired'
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
  /** The server accepted and told the browser where to go. */
  | { kind: 'navigate'; to: string }
  | { kind: 'error'; code: AuthErrorCode; message: string; retryAfterSec: number | null };

export type AuthFlow = 'sign_in' | 'onboarding';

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
  return flow === 'onboarding'
    ? 'The username may or may not have been saved. Reload this page: if it was saved, your first steps appear; if not, choose again.'
    : 'Check your connection and try again.';
}

/** Product wording for each failure, by flow. Server text is used only when it is meant for people. */
export function errorWording(flow: AuthFlow, code: AuthErrorCode, retryAfterSec: number | null): string {
  switch (code) {
    case 'invalid_credentials':
      return 'That email and password do not match an account. Check both and try again.';
    case 'session_expired':
      return 'Your sign-in has ended. Sign in again, then come back to this step.';
    case 'username_taken':
      return 'That username is taken or reserved. Choose another; what you typed is kept below.';
    case 'rate_limited':
      return retryAfterSec !== null && retryAfterSec > 0
        ? `Too many attempts. You can try again in ${retryAfterSec} ${retryAfterSec === 1 ? 'second' : 'seconds'}.`
        : 'Too many attempts. Wait a moment and try again.';
    case 'refused':
      return 'The server refused this request. Reload the page and try again from tanduna.com.';
    case 'unavailable':
      return flow === 'onboarding'
        ? 'Username setup is not available on this server yet.'
        : 'Sign-in is not available on this server right now.';
    case 'server_error':
      return `The server could not finish. ${uncertainNextStep(flow)}`;
    case 'transport':
      return `The connection failed before the server answered. ${uncertainNextStep(flow)}`;
    case 'invalid_input':
      return flow === 'onboarding'
        ? `Usernames use 3 to 24 characters: lowercase letters, numbers and underscores, starting with a letter. For example ${USERNAME_EXAMPLE}.`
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
  const destination = safeNextPath(body?.redirectTo) ?? safeNextPath(body?.next) ?? safeNextPath(body?.location);

  if (status >= 200 && status < 300) {
    return { kind: 'navigate', to: destination ?? DEFAULT_AFTER_AUTH };
  }

  let errorCode: AuthErrorCode;
  // 401 means a wrong pair when signing in, and an ended session afterwards.
  if (status === 401) errorCode = flow === 'sign_in' ? 'invalid_credentials' : 'session_expired';
  else if (status === 409) errorCode = conflictCode(flow);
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
  return flow === 'onboarding' ? 'username_taken' : 'unexpected';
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

/* Light client-side checks ------------------------------------------------------- */

/** Enough to catch an empty or obviously malformed address before a round trip; the server decides the rest. */
export function emailProblem(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Enter your email address.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'Enter a complete email address, like name@example.com.';
  return null;
}

export function passwordProblem(password: string): string | null {
  return password ? null : 'Enter your password.';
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
