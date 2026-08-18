import type { User } from '../models.js';
import type { AuthSessionResult } from '../query-types.js';
import type { PgContext } from './client.js';
import { notImplemented } from './not-implemented.js';

export async function beginGitHubOAuth(
  _ctx: PgContext,
  _input: { redirectTo?: string | null; reauthSessionToken?: string | null },
): Promise<{ state: string; authorizeUrl: string }> {
  notImplemented('beginGitHubOAuth');
}

export async function completeGitHubOAuth(
  _ctx: PgContext,
  _input: { state: string; code: string; ip?: string | null; userAgent?: string | null },
): Promise<AuthSessionResult> {
  notImplemented('completeGitHubOAuth');
}

export async function beginMagicLink(
  _ctx: PgContext,
  _input: { email: string; redirectTo?: string | null; reauthSessionToken?: string | null },
): Promise<{ requested: true }> {
  notImplemented('beginMagicLink');
}

export async function completeMagicLink(
  _ctx: PgContext,
  _input: { token: string; ip?: string | null; userAgent?: string | null },
): Promise<AuthSessionResult> {
  notImplemented('completeMagicLink');
}

export async function claimUsername(
  _ctx: PgContext,
  _userId: string,
  _username: string,
): Promise<User> {
  notImplemented('claimUsername');
}
