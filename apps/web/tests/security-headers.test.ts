import { expect, test } from 'vitest';
import {
  CONTENT_SECURITY_POLICY,
  clerkFrontendApiHost,
  SECURITY_HEADERS,
  nextSecurityHeaderSources,
} from '../lib/security-headers';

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
  expect(SECURITY_HEADERS.find((header) => header.key === 'X-Content-Type-Options')?.value).toBe(
    'nosniff',
  );
  expect(SECURITY_HEADERS.find((header) => header.key === 'Referrer-Policy')?.value).toBe(
    'strict-origin-when-cross-origin',
  );
  expect(SECURITY_HEADERS.find((header) => header.key === 'X-Frame-Options')?.value).toBe('DENY');
  expect(nextSecurityHeaderSources().some((entry) => entry.source === '/')).toBe(true);
});

test('only explicit development permits eval without changing the production policy', () => {
  for (const route of nextSecurityHeaderSources('development', undefined)) {
    const csp = route.headers.find((header) => header.key === 'Content-Security-Policy')!.value;
    expect(csp.replace(" 'unsafe-eval'", '')).toBe(CONTENT_SECURITY_POLICY);
    expect(csp).toContain("'unsafe-eval'");
    expect(route.headers.filter((header) => header.key !== 'Content-Security-Policy')).toEqual(
      SECURITY_HEADERS.filter((header) => header.key !== 'Content-Security-Policy'),
    );
  }
  for (const environment of ['production', 'test', '', 'preview']) {
    for (const route of nextSecurityHeaderSources(environment, undefined)) {
      expect(route.headers).toEqual(SECURITY_HEADERS);
      expect(
        route.headers.find((header) => header.key === 'Content-Security-Policy')!.value,
      ).not.toContain("'unsafe-eval'");
    }
  }
  expect(CONTENT_SECURITY_POLICY).not.toContain("'unsafe-eval'");
});

test('a Clerk publishable key opens only its own Frontend API, avatars and the bot check', () => {
  const key = `pk_live_${Buffer.from('clerk.tanduna.com$').toString('base64')}`;
  expect(clerkFrontendApiHost(key)).toBe('clerk.tanduna.com');
  for (const bad of [undefined, '', 'pk_live_', `pk_live_${Buffer.from('evil.example').toString('base64')}`, `pk_live_${Buffer.from("x.com; script-src *$").toString('base64')}`]) {
    expect(clerkFrontendApiHost(bad)).toBeNull();
  }
  const csp = nextSecurityHeaderSources('production', key)[0]!.headers.find((header) => header.key === 'Content-Security-Policy')!.value;
  expect(csp).toContain("script-src 'self' 'unsafe-inline' https://clerk.tanduna.com https://challenges.cloudflare.com https://*.protect.clerk.com");
  expect(csp).toContain("connect-src 'self' https://clerk.tanduna.com https://*.protect.clerk.com:*");
  expect(csp).toContain('frame-src https://challenges.cloudflare.com');
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain("'unsafe-eval'");
  // The only wildcard is Clerk's bot-protection host family.
  expect(csp.replaceAll('https://*.protect.clerk.com:*', '').replaceAll('https://*.protect.clerk.com', '')).not.toMatch(/\*/);
});
