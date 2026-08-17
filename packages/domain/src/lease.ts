import { DomainError } from './errors.js';
import { sha256Hex, timingSafeEqual } from './canonical.js';

export const DEFAULT_LEASE_TTL_MS = 15 * 60 * 1000;

export interface ExecutionLease {
  id: string;
  pledgeId: string;
  runId: string;
  runnerId: string;
  manifestId: string;
  manifestDigest: string;
  tokenHash: string;
  expiresAt: number;
  claimedAt: number | null;
  revokedAt: number | null;
}

export async function hashLeaseToken(token: string): Promise<string> {
  return sha256Hex(token);
}

export async function issueLeaseToken(): Promise<{ token: string; tokenHash: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { token, tokenHash: await hashLeaseToken(token) };
}

export async function claimLease(
  lease: ExecutionLease,
  presentedToken: string,
  now: number,
): Promise<ExecutionLease> {
  if (lease.revokedAt !== null) {
    throw new DomainError('FORBIDDEN', 'Lease revoked');
  }
  if (lease.expiresAt <= now) {
    throw new DomainError('INVALID_STATE', 'Lease expired');
  }
  if (lease.claimedAt !== null) {
    throw new DomainError('LEASE_REPLAY', 'Lease already claimed');
  }
  const presentedHash = await hashLeaseToken(presentedToken);
  if (!timingSafeEqual(presentedHash, lease.tokenHash)) {
    throw new DomainError('FORBIDDEN', 'Lease token mismatch');
  }
  return { ...lease, claimedAt: now };
}

export function assertManifestMatch(expectedDigest: string, presentedDigest: string): void {
  if (expectedDigest !== presentedDigest) {
    throw new DomainError('MANIFEST_MISMATCH', 'Runner refused mismatched execution manifest', {
      expectedDigest,
      presentedDigest,
    });
  }
}
