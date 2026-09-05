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
    const identity = await configuredSupabaseAuthClient().verifyAccessToken(match[1] ?? '');
    return app.resolveSupabaseActor(identity);
  } catch {
    return null;
  }
}
