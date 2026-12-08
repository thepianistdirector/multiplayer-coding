/**
 * Cloudflare Workers: the Postgres connection strings are Hyperdrive bindings (objects that never
 * appear in process.env). With DATABASE_HYPERDRIVE=1 they are copied into the env the runtime reads,
 * one binding per database role, so row-level security still sees app_user and app_service apart.
 */
export async function applyHyperdriveBindings(env: NodeJS.Dict<string>): Promise<void> {
  // Always from the bindings: a leftover APP_DATABASE_URL must never point a Hyperdrive deployment elsewhere.
  if (env.DATABASE_HYPERDRIVE !== '1') return;
  const { getCloudflareContext } = await import('@opennextjs/cloudflare');
  const bindings = getCloudflareContext().env as unknown as Record<string, { connectionString?: string } | undefined>;
  const app = bindings.HYPERDRIVE_APP?.connectionString;
  const service = bindings.HYPERDRIVE_SERVICE?.connectionString;
  if (!app || !service) throw new Error('DATABASE_HYPERDRIVE=1 requires the HYPERDRIVE_APP and HYPERDRIVE_SERVICE bindings');
  env.APP_DATABASE_URL = app;
  env.SERVICE_DATABASE_URL = service;
  // Only a presence check reads it once migrations are external; the owner role never reaches a Worker.
  env.DATABASE_URL = app;
}

/**
 * The current request's execution context. A Worker may not hand I/O between requests, so on
 * Workers the app runtime (and its database pools) is cached per request under this key.
 */
export async function currentRequestScope(): Promise<object> {
  const { getCloudflareContext } = await import('@opennextjs/cloudflare');
  return getCloudflareContext().ctx as unknown as object;
}
