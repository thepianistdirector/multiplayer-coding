export interface PublicMcpConfig {
  origin: string;
  mcpUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
}

function httpOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

function supabaseOrigin(value: string | undefined): string | null {
  const origin = httpOrigin(value);
  if (!origin) return null;
  const url = new URL(origin);
  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'localhost' &&
    url.hostname !== '127.0.0.1'
  ) {
    return null;
  }
  return origin;
}

export function resolvePublicMcpConfig(
  requestUrl: string,
  env: NodeJS.Dict<string> = process.env,
): PublicMcpConfig | null {
  if (env.AUTH_MODE !== 'supabase') return null;
  const supabaseUrl = supabaseOrigin(env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL);
  const supabasePublishableKey =
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabasePublishableKey?.trim()) return null;

  const origin = httpOrigin(env.NEXT_PUBLIC_APP_URL) ?? httpOrigin(requestUrl);
  if (!origin) return null;
  return {
    origin,
    mcpUrl: new URL('/api/mcp', origin).toString(),
    supabaseUrl,
    supabasePublishableKey: supabasePublishableKey.trim(),
  };
}
