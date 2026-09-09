import { isDomainError } from '@multiplayer/domain';
import { loadConfig } from '@multiplayer/config';
import type { AppContract, User } from '@multiplayer/server';
import { configuredSupabaseAuthClient } from './supabase';

export async function resolveSupabaseBearerActor(
  request: Request,
  app: AppContract,
): Promise<User | null> {
  if (loadConfig().authMode !== 'supabase') return null;
  const authorization = request.headers.get('authorization') ?? '';
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match) return null;
  try {
    const identity = await configuredSupabaseAuthClient(process.env, (input, init) => fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) })).verifyAccessToken(match[1] ?? '');
    return await app.resolveSupabaseActor(identity);
  } catch (error) {
    if (isDomainError(error) && error.code === 'UNAUTHORIZED') return null;
    throw error;
  }
}
