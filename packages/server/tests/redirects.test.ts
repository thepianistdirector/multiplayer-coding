import { describe, expect, it } from 'vitest';
import { sanitizeRedirect } from '../src/auth/redirects.js';

describe('sanitizeRedirect', () => {
  const allowlist = ['https://good.example', 'https://app.example:8443'] as const;

  it('rejects protocol-relative and slash-backslash open redirects', () => {
    expect(sanitizeRedirect('//evil.example', allowlist)).toBe('/app');
    expect(sanitizeRedirect('/\\evil.example', allowlist)).toBe('/app');
  });

  it('rejects non-allowlisted absolute URLs and javascript URLs', () => {
    expect(sanitizeRedirect('https://evil.example/a', allowlist)).toBe('/app');
    expect(sanitizeRedirect('javascript:alert(1)', allowlist)).toBe('/app');
    expect(sanitizeRedirect('HTTPS://evil.example/a', allowlist)).toBe('/app');
  });

  it('accepts safe relative paths including query and hash', () => {
    expect(sanitizeRedirect('/ok', allowlist)).toBe('/ok');
    expect(sanitizeRedirect('/ok?x=1#y', allowlist)).toBe('/ok?x=1#y');
  });

  it('does not treat percent-encoded slashes as an absolute URL', () => {
    expect(sanitizeRedirect('%2F%2Fevil.example', allowlist)).toBe('/app');
    expect(sanitizeRedirect('/%2F%2Fevil.example', allowlist)).toBe('/app');
  });

  it('falls back for empty and null', () => {
    expect(sanitizeRedirect('', allowlist)).toBe('/app');
    expect(sanitizeRedirect(null, allowlist)).toBe('/app');
    expect(sanitizeRedirect(undefined, allowlist)).toBe('/app');
  });

  it('accepts an allowlisted absolute origin and rejects others', () => {
    expect(sanitizeRedirect('https://good.example/path?q=1#h', allowlist)).toBe(
      'https://good.example/path?q=1#h',
    );
    expect(sanitizeRedirect('https://app.example:8443/join', allowlist)).toBe(
      'https://app.example:8443/join',
    );
    expect(sanitizeRedirect('https://other.example/', allowlist)).toBe('/app');
  });

  it('rejects embedded-@ authority tricks', () => {
    expect(sanitizeRedirect('https://good.example@evil.example', allowlist)).toBe('/app');
  });
});
