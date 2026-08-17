/**
 * CSRF coverage note: Server Actions in apps/web/app/** do NOT call
 * assertSameOrigin. Next.js already rejects cross-origin Server Action
 * invocations natively (Origin must match Host, plus the explicit
 * `experimental.serverActions.allowedOrigins: []` in next.config.ts, which
 * allows no extra origins). This helper guards the plain API mutation
 * routes (sign-in, webhooks), which Next does not protect.
 */
export class OriginError extends Error {
  readonly status = 403;

  constructor() {
    super('Invalid origin');
    this.name = 'OriginError';
  }
}

/**
 * Forwarded headers (x-forwarded-host, x-forwarded-for) are attacker-controlled
 * unless an explicit reverse proxy we trust sits in front of the app. Only
 * honor them when the deployment opts in via TRUSTED_PROXY=true.
 */
export function trustedProxy(): boolean {
  return process.env.TRUSTED_PROXY === 'true';
}

export function requestHosts(request: Request): string[] {
  const hosts: string[] = [];
  if (trustedProxy()) {
    const forwarded = request.headers.get('x-forwarded-host');
    if (forwarded) hosts.push(forwarded.split(',')[0]!.trim());
  }
  const host = request.headers.get('host');
  if (host) hosts.push(host);
  try {
    hosts.push(new URL(request.url).host);
  } catch {
    /* ignore invalid URL */
  }
  return hosts.filter(Boolean);
}

export function allowedOrigins(request: Request): Set<string> {
  const origins = new Set<string>();
  for (const host of requestHosts(request)) {
    origins.add(`http://${host}`);
    origins.add(`https://${host}`);
  }
  try {
    origins.add(new URL(request.url).origin);
  } catch {
    /* ignore */
  }
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) {
    try {
      origins.add(new URL(configured).origin);
    } catch {
      /* ignore malformed env value */
    }
  }
  return origins;
}

export function requestOrigin(request: Request): string | null {
  const origin = request.headers.get('origin');
  if (origin) return origin;
  const referer = request.headers.get('referer');
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

export function assertSameOrigin(request: Request, options: { required?: boolean } = {}): void {
  const required = options.required ?? true;
  const origin = requestOrigin(request);
  if (!origin) {
    if (required) throw new OriginError();
    return;
  }
  if (!allowedOrigins(request).has(origin)) {
    throw new OriginError();
  }
}
