/**
 * Next.js App Router emits inline scripts for hydration and the Flight payload.
 * `script-src 'unsafe-inline'` is required until a nonce/hash pipeline is wired.
 * `style-src 'unsafe-inline'` covers the same runtime-injected styles.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * The Clerk Frontend API host named by a publishable key (pk_test_ or pk_live_ then base64 of
 * "<host>$"), or null when the key is absent or malformed.
 */
export function clerkFrontendApiHost(publishableKey: string | undefined): string | null {
  const match = /^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/.exec(publishableKey?.trim() ?? '');
  if (!match) return null;
  const decoded = Buffer.from(match[1]!, 'base64').toString('utf8');
  const host = decoded.endsWith('$') ? decoded.slice(0, -1) : '';
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) ? host : null;
}

/** The policy, widened only for what Clerk's sign-in needs: its Frontend API, avatars and bot check. */
export function contentSecurityPolicy(clerkHost: string | null = null): string {
  if (!clerkHost) return CONTENT_SECURITY_POLICY;
  const frontendApi = `https://${clerkHost}`;
  const turnstile = 'https://challenges.cloudflare.com';
  // Clerk's bot protection: its loader and scripts, and probes to per-instance hosts on several ports.
  const protect = 'https://*.protect.clerk.com';
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' ${frontendApi} ${turnstile} ${protect}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://img.clerk.com",
    `connect-src 'self' ${frontendApi} ${protect}:*`,
    "font-src 'self'",
    `frame-src ${turnstile}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export const SECURITY_HEADERS: Array<{ key: string; value: string }> = [
  { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
];

export function nextSecurityHeaderSources(
  environment = process.env.NODE_ENV,
  clerkPublishableKey = process.env.AUTH_MODE === 'clerk' ? process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY : undefined,
): Array<{
  source: string;
  headers: Array<{ key: string; value: string }>;
}> {
  const policy = contentSecurityPolicy(clerkFrontendApiHost(clerkPublishableKey));
  const base = SECURITY_HEADERS.map((header) =>
    header.key === 'Content-Security-Policy' ? { ...header, value: policy } : header,
  );
  // Next's development bundle uses eval for debugging. Keep every other mode
  // on the production policy, including an unset or unexpected environment.
  const headers =
    environment === 'development'
      ? base.map((header) =>
          header.key === 'Content-Security-Policy'
            ? {
                ...header,
                value: header.value.replace(
                  "script-src 'self' 'unsafe-inline'",
                  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
                ),
              }
            : header,
        )
      : base;
  return [
    { source: '/:path*', headers },
    { source: '/', headers },
  ];
}
