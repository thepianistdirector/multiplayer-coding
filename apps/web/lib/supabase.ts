import { loadConfig } from '@multiplayer/config';
import { createSupabaseAuthClient, type SupabaseAuthClient } from '@multiplayer/server';

export function supabaseCallbackUrl(env: NodeJS.Dict<string> = process.env): string {
  return new URL('/auth/callback', loadConfig(env).appUrl).href;
}

export function configuredSupabaseAuthClient(
  env: NodeJS.Dict<string> = process.env,
  request: typeof fetch = fetch,
): SupabaseAuthClient {
  const config = loadConfig(env);
  if (config.authMode !== 'supabase') throw new Error('Supabase Auth is not enabled');
  return createSupabaseAuthClient({
    url: config.supabaseUrl,
    publishableKey: config.supabasePublishableKey,
    fetch: request,
  });
}
