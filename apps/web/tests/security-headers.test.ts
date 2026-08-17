import { expect, test } from 'vitest';
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, nextSecurityHeaderSources } from '../lib/security-headers';

test('security header set includes CSP and browser hardening', () => {
  const keys = SECURITY_HEADERS.map((header) => header.key);
  expect(keys).toEqual([
    'Content-Security-Policy',
    'X-Content-Type-Options',
    'Referrer-Policy',
    'X-Frame-Options',
    'Permissions-Policy',
  ]);
  expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
  expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self' 'unsafe-inline'");
  expect(CONTENT_SECURITY_POLICY).toContain("img-src 'self' data: blob:");
  expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
  expect(SECURITY_HEADERS.find((header) => header.key === 'X-Content-Type-Options')?.value).toBe('nosniff');
  expect(SECURITY_HEADERS.find((header) => header.key === 'Referrer-Policy')?.value).toBe(
    'strict-origin-when-cross-origin',
  );
  expect(SECURITY_HEADERS.find((header) => header.key === 'X-Frame-Options')?.value).toBe('DENY');
  expect(nextSecurityHeaderSources().some((entry) => entry.source === '/')).toBe(true);
});
