export interface AppConfig {
  appName: string;
  appUrl: string;
  appEnv: string;
  authMode: 'local' | 'supabase';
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
}

const UNSUPPORTED_LIVE_MODES: Array<{
  label: string;
  isSet: (config: AppConfig) => boolean;
}> = [
  { label: 'GITHUB_MODE=live', isSet: (config) => config.githubMode === 'live' },
  { label: 'BILLING_MODE=live', isSet: (config) => config.billingMode === 'live' },
  { label: 'STORAGE_MODE=r2', isSet: (config) => config.storageMode === 'r2' },
  { label: 'AUTH_MODE=supabase', isSet: (config) => config.authMode === 'supabase' },
  { label: 'AUTH_EMAIL_MODE=live', isSet: (config) => config.authEmailMode === 'live' },
];

function csvOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function loadConfig(env: NodeJS.Dict<string> = process.env): AppConfig {
  return {
    appName: env.NEXT_PUBLIC_APP_NAME ?? 'MULTIPLAYER',
    appUrl: env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
    appEnv: env.APP_ENV ?? 'development',
    authMode: env.AUTH_MODE === 'supabase' ? 'supabase' : 'local',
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

  assertLiveGitHubSecrets(config);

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
  if (config.localSessionSecret.startsWith('dev-')) {
    throw new Error('LOCAL_SESSION_SECRET must be rotated for production');
  }
  if (config.persistenceMode !== 'postgres' || !env.DATABASE_URL) {
    throw new Error('Production requires PERSISTENCE_MODE=postgres and DATABASE_URL');
  }
}
