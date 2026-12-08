export const DEFAULT_ANALYTICS_TIMEOUT_MS = 2_000;
export const MAX_ANALYTICS_TIMEOUT_MS = 10_000;

/** Public webhook ingress stays disabled until an independent verifier is configured. */
export function configuredWebhookSecret(value: string | undefined): string | undefined {
  if (
    !value?.trim() ||
    value.trim() === 'dev-lemonsqueezy-secret' ||
    value.trim() === 'dev-github-webhook-secret'
  )
    return undefined;
  return value;
}

export type AnalyticsConfig =
  | { mode: 'disabled' }
  | {
      mode: 'posthog';
      host: string;
      projectToken: string;
      timeoutMs: number;
    };

export interface AppConfig {
  appName: string;
  appUrl: string;
  appEnv: string;
  authMode: 'local' | 'supabase' | 'clerk';
  supabaseUrl: string;
  supabasePublishableKey: string;
  persistenceMode: 'file' | 'memory' | 'postgres';
  dataDir: string;
  githubMode: 'mock' | 'live';
  authGitHubMode: 'mock' | 'live';
  authEmailMode: 'mock' | 'live';
  githubOAuthClientId: string;
  githubOAuthClientSecret: string;
  authRedirectAllowlist: string[];
  billingMode: 'mock' | 'live';
  storageMode: 'local' | 'r2';
  imageGenerationEnabled: boolean;
  localSessionSecret: string;
  platformSigningKey: string;
  runnerGatewaySigningKey: string;
  analytics: AnalyticsConfig;
}

const UNSUPPORTED_LIVE_MODES: Array<{
  label: string;
  isSet: (config: AppConfig) => boolean;
}> = [
  { label: 'GITHUB_MODE=live', isSet: (config) => config.githubMode === 'live' },
  { label: 'BILLING_MODE=live', isSet: (config) => config.billingMode === 'live' },
  { label: 'STORAGE_MODE=r2', isSet: (config) => config.storageMode === 'r2' },
  { label: 'AUTH_EMAIL_MODE=live', isSet: (config) => config.authEmailMode === 'live' },
];

function csvOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function requiredAnalyticsValue(
  env: NodeJS.Dict<string>,
  key: 'POSTHOG_HOST' | 'POSTHOG_PROJECT_TOKEN',
): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(`ANALYTICS_MODE=posthog requires ${key}`);
  }
  return value;
}

function normalizePostHogHost(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('POSTHOG_HOST must be an absolute HTTP(S) URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('POSTHOG_HOST must be an absolute HTTP(S) URL');
  }
  return parsed.href.replace(/\/+$/, '');
}

function analyticsTimeout(value: string | undefined): number {
  if (value === undefined) return DEFAULT_ANALYTICS_TIMEOUT_MS;
  const timeoutMs = Number(value);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_ANALYTICS_TIMEOUT_MS) {
    throw new Error(
      `ANALYTICS_TIMEOUT_MS must be an integer between 1 and ${MAX_ANALYTICS_TIMEOUT_MS}`,
    );
  }
  return timeoutMs;
}

function loadAnalyticsConfig(env: NodeJS.Dict<string>): AnalyticsConfig {
  const mode = env.ANALYTICS_MODE?.trim() || 'disabled';
  if (mode === 'disabled') return { mode: 'disabled' };
  if (mode !== 'posthog') {
    throw new Error('ANALYTICS_MODE must be disabled or posthog');
  }
  return {
    mode,
    host: normalizePostHogHost(requiredAnalyticsValue(env, 'POSTHOG_HOST')),
    projectToken: requiredAnalyticsValue(env, 'POSTHOG_PROJECT_TOKEN'),
    timeoutMs: analyticsTimeout(env.ANALYTICS_TIMEOUT_MS),
  };
}

export function loadConfig(env: NodeJS.Dict<string> = process.env): AppConfig {
  return {
    appName: env.NEXT_PUBLIC_APP_NAME ?? 'MULTIPLAYER',
    appUrl: env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
    appEnv: env.APP_ENV ?? 'development',
    authMode:
      env.AUTH_MODE === 'supabase' ? 'supabase' : env.AUTH_MODE === 'clerk' ? 'clerk' : 'local',
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL ?? '',
    supabasePublishableKey:
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_PUBLISHABLE_KEY ?? '',
    persistenceMode:
      env.PERSISTENCE_MODE === 'postgres'
        ? 'postgres'
        : env.PERSISTENCE_MODE === 'memory'
          ? 'memory'
          : env.PERSISTENCE_MODE === 'file'
            ? 'file'
            : env.DATABASE_URL
              ? 'postgres'
              : 'file',
    dataDir: env.DATA_DIR ?? '.data',
    githubMode: env.GITHUB_MODE === 'live' ? 'live' : 'mock',
    authGitHubMode: env.AUTH_GITHUB_MODE === 'live' ? 'live' : 'mock',
    authEmailMode: env.AUTH_EMAIL_MODE === 'live' ? 'live' : 'mock',
    githubOAuthClientId: env.GITHUB_OAUTH_CLIENT_ID ?? '',
    githubOAuthClientSecret: env.GITHUB_OAUTH_CLIENT_SECRET ?? '',
    authRedirectAllowlist: csvOrigins(env.AUTH_REDIRECT_ALLOWLIST),
    billingMode: env.BILLING_MODE === 'live' ? 'live' : 'mock',
    storageMode: env.STORAGE_MODE === 'r2' ? 'r2' : 'local',
    imageGenerationEnabled: env.IMAGE_GENERATION_ENABLED === 'true',
    localSessionSecret: env.LOCAL_SESSION_SECRET ?? 'dev-only-change-me-to-32-bytes-min!!',
    platformSigningKey: env.PLATFORM_SIGNING_KEY ?? 'dev-platform-signing-key-32b!!',
    runnerGatewaySigningKey: env.RUNNER_GATEWAY_SIGNING_KEY ?? 'dev-runner-gateway-signing-key',
    analytics: loadAnalyticsConfig(env),
  };
}

export function unsupportedLiveModes(config: AppConfig): string[] {
  return UNSUPPORTED_LIVE_MODES.filter((mode) => mode.isSet(config)).map((mode) => mode.label);
}

function assertLiveGitHubSecrets(config: AppConfig): void {
  if (config.authGitHubMode !== 'live') return;
  if (config.githubOAuthClientId && config.githubOAuthClientSecret) return;
  const message =
    'AUTH_GITHUB_MODE=live requires GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET';
  if (config.appEnv === 'production') {
    throw new Error(message);
  }
  console.warn(message);
}

export function assertProductionConfig(config: AppConfig, env: NodeJS.Dict<string>): void {
  const unsupported = unsupportedLiveModes(config);
  if (unsupported.length > 0) {
    const message = `unsupported: ${unsupported.join(', ')} is not implemented`;
    if (config.appEnv === 'production') {
      throw new Error(message);
    }
    console.warn(message);
  }

  if (config.authMode === 'local') assertLiveGitHubSecrets(config);

  if (config.appEnv !== 'production') return;

  const required = [
    'NEXT_PUBLIC_APP_URL',
    'APP_ENCRYPTION_KEY',
    'AUDIT_HASH_KEY',
    'INTERNAL_API_SECRET',
  ];
  const missing = required.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required production environment: ${missing.join(', ')}`);
  }

  // Fail closed on a mock identity provider.
  //
  // The mock GitHub provider accepts `mock-code:<login>` as proof of identity, so
  // a production deployment left on the default AUTH_GITHUB_MODE=mock hands a
  // session to anyone who names a login. assertLiveGitHubSecrets only validated
  // credentials once live was already selected, which is the wrong direction: the
  // dangerous configuration is the default one.
  if (config.authMode === 'supabase') {
    const missingSupabase = [
      !config.supabaseUrl ? 'NEXT_PUBLIC_SUPABASE_URL' : null,
      !config.supabasePublishableKey ? 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' : null,
    ].filter((key): key is string => key != null);
    if (missingSupabase.length > 0) {
      throw new Error(`AUTH_MODE=supabase requires ${missingSupabase.join(' and ')}`);
    }
  } else if (config.authMode === 'clerk') {
    // The keys live outside AppConfig: only the Clerk routes read them, and the secret never reaches a client.
    for (const key of [
      'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY',
      'CLERK_SECRET_KEY',
      'CLERK_WEBHOOK_SIGNING_SECRET',
    ]) {
      if (!env[key]) throw new Error(`AUTH_MODE=clerk requires ${key}`);
    }
  } else if (config.authGitHubMode === 'mock') {
    throw new Error('Production requires AUTH_GITHUB_MODE=live');
  }
  if (config.localSessionSecret.startsWith('dev-')) {
    throw new Error('LOCAL_SESSION_SECRET must be rotated for production');
  }
  // On Cloudflare Workers the connection strings come from Hyperdrive bindings at request time.
  if (
    config.persistenceMode !== 'postgres' ||
    (!env.DATABASE_URL && env.DATABASE_HYPERDRIVE !== '1')
  ) {
    throw new Error('Production requires PERSISTENCE_MODE=postgres and DATABASE_URL');
  }
  // A no-op transport cannot be treated as successful in production. Until a
  // live provider is configured, refusing to boot is the only truthful behavior:
  // otherwise auth requests appear successful while no link can be delivered.
  if (config.authMode === 'local' && config.authEmailMode === 'mock') {
    throw new Error('Production requires AUTH_EMAIL_MODE=live');
  }
}
