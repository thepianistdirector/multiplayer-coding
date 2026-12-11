import type { ClerkIdentity } from '../../src/auth/clerk-provider.js';

/** A verified Clerk identity. `name` (letters and digits) names the person, account and session. */
export function clerkIdentity(name: string, overrides: Partial<ClerkIdentity> = {}): ClerkIdentity {
  return {
    subject: `user_${name}`,
    email: `${name}@clerk.test`,
    displayName: name,
    source: 'github',
    verifiedAt: Date.now() - 1000,
    externalSessionId: `sess_${name}`,
    ...overrides,
  };
}
