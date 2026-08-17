export const RESERVED_USERNAMES = new Set(
  [
    'admin',
    'administrator',
    'support',
    'help',
    'security',
    'system',
    'root',
    'api',
    'www',
    'mail',
    'billing',
    'official',
    'multiplayer',
    'moderator',
    'staff',
    'null',
    'undefined',
    'me',
    'settings',
    'login',
    'signup',
    'explore',
    'search',
    'jams',
    'pricing',
    'sponsor',
  ].map((name) => name.toLowerCase()),
);

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(normalizeUsername(username));
}

export function isValidUsername(username: string): boolean {
  return /^[a-z][a-z0-9_]{2,23}$/.test(normalizeUsername(username));
}
