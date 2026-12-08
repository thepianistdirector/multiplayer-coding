import pg from 'pg';

export interface PoolLimits {
  /**
   * Connections this pool may open. The default matches pg's own, and the reason it is a
   * parameter at all is the test suite: twenty-six files, three pools each, ten
   * connections apiece is three hundred against a server that allows a hundred. Nothing
   * hits that ceiling while every query is fast, which is why it stayed hidden — it took a
   * pin that made one statement wait to turn a shared database into connection errors
   * across unrelated files.
   */
  max?: number;
}

/**
 * `DATABASE_POOL_PROFILE=edge` is for Cloudflare Workers behind Hyperdrive. A Worker may not reuse a
 * socket opened by another request, so the web app builds one pool per request (apps/web getApp) and
 * that pool reuses its connections for the rest of the request; Hyperdrive keeps the real pool at the
 * edge. Every RLS setting is transaction-local (set_config(..., true)), so a reused connection carries
 * nothing between checkouts. One connection per query made a page that fans out into dozens of queries
 * queue past the connection timeout. At most two per pool leaves outbound headroom under the
 * per-request connection limit. TLS and the session timeouts come from Hyperdrive and the role defaults.
 */
function edgeProfile(): boolean {
  return process.env.DATABASE_POOL_PROFILE === 'edge';
}

export function createPool(url: string, limits: PoolLimits = {}): pg.Pool {
  if (edgeProfile()) {
    return new pg.Pool({
      connectionString: url,
      max: Math.min(limits.max ?? 2, 2),
      connectionTimeoutMillis: 10_000,
    });
  }
  const ca = process.env.DATABASE_SSL_CA;
  const connectionUrl = new URL(url);
  // pg's URL sslmode would replace the explicit CA configuration below.
  if (ca) connectionUrl.searchParams.delete('sslmode');
  return new pg.Pool({
    connectionString: connectionUrl.toString(),
    ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}),
    max: limits.max,
    // Bounded waits. The login path and the account-transfer path contend on the
    // same user row by design; without a timeout, one slow or stuck transaction
    // turns that contention into an outage rather than an error, and a reviewer
    // showed a flood of sign-in attempts stalling a transfer indefinitely.
    // idle_in_transaction_session_timeout covers the case where the process holding
    // the row stops making progress entirely.
    options: '-c lock_timeout=3000 -c idle_in_transaction_session_timeout=15000',
    // The queue for a connection was the one wait left unbounded, and that is the wait
    // that hurts to diagnose: because lock_timeout already caps a lock wait at 3s, a
    // caller stalled for longer than that is waiting for a connection, not a row. An
    // intermittent 15s stall in the Postgres test suite read as a mysterious test
    // timeout for exactly this reason. Ten seconds is far above any healthy checkout
    // and turns the next occurrence into an error that names itself.
    connectionTimeoutMillis: 10_000,
  });
}

export function appDatabaseUrl(ownerUrl: string): string {
  const fromEnv = process.env.APP_DATABASE_URL;
  if (fromEnv) return fromEnv;
  const parsed = new URL(ownerUrl);
  parsed.username = 'app_user';
  parsed.password = 'app_user';
  return parsed.toString();
}

/** Trusted server writes (grants, billing webhook). Password is a server secret. */
export function serviceDatabaseUrl(ownerUrl: string): string {
  const fromEnv = process.env.SERVICE_DATABASE_URL;
  if (fromEnv) return fromEnv;
  const parsed = new URL(ownerUrl);
  parsed.username = 'app_service';
  parsed.password = 'app_service';
  return parsed.toString();
}

export function createServicePool(ownerUrl: string, limits: PoolLimits = {}): pg.Pool {
  return createPool(serviceDatabaseUrl(ownerUrl), limits);
}
