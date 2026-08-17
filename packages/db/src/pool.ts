import pg from 'pg';

export function createPool(url: string): pg.Pool {
  return new pg.Pool({ connectionString: url });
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

export function createServicePool(ownerUrl: string): pg.Pool {
  return createPool(serviceDatabaseUrl(ownerUrl));
}
