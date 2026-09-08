const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function localDatabaseTarget(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL for db:reset');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must be a PostgreSQL URL for db:reset');
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error('db:reset refuses non-loopback DATABASE_URL targets');
  }
  const database = parsed.pathname.replace(/^\//, '');
  if (!database) throw new Error('DATABASE_URL must name a database for db:reset');
  return {
    connectionString,
    display: `${parsed.hostname}:${parsed.port || '5432'}/${database}`,
  };
}
