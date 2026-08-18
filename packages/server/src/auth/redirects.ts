const FALLBACK = '/app';

function hasForbiddenChars(value: string): boolean {
  if (/[\s\\]/.test(value)) return true;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isAbsoluteUrl(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z+\-.]*:/.test(value);
}

export function sanitizeRedirect(
  redirectTo: string | null | undefined,
  allowlist: readonly string[],
): string {
  if (redirectTo == null || redirectTo === '') return FALLBACK;
  const value = redirectTo;
  if (hasForbiddenChars(value)) return FALLBACK;

  if (isAbsoluteUrl(value)) {
    try {
      const url = new URL(value);
      if (url.username || url.password) return FALLBACK;
      if (!allowlist.includes(url.origin)) return FALLBACK;
      return `${url.origin}${url.pathname}${url.search}${url.hash}`;
    } catch {
      return FALLBACK;
    }
  }

  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return FALLBACK;
  }
  const colon = value.indexOf(':');
  const slash = value.indexOf('/');
  if (colon !== -1 && colon < slash) return FALLBACK;

  try {
    const url = new URL(value, 'http://localhost');
    if (url.origin !== 'http://localhost') return FALLBACK;
    let pathname = url.pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return FALLBACK;
    }
    if (pathname.startsWith('//') || pathname.startsWith('/\\') || hasForbiddenChars(pathname)) {
      return FALLBACK;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return FALLBACK;
  }
}
