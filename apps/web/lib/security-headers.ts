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

export function nextSecurityHeaderSources(environment = process.env.NODE_ENV): Array<{
  source: string;
  headers: Array<{ key: string; value: string }>;
}> {
  // Next's development bundle uses eval for debugging. Keep every other mode
  // on the production policy, including an unset or unexpected environment.
  const headers =
    environment === 'development'
      ? SECURITY_HEADERS.map((header) =>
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
      : SECURITY_HEADERS;
  return [
    { source: '/:path*', headers },
    { source: '/', headers },
  ];
}
