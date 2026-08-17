import { digestPayload, hashLeaseToken, newUuidV4, randomHex, signPayload } from './crypto.ts';
import type { ExecutionLease, ExecutionManifest, LeaseRecord, RunnerRecord, SignedManifest } from './types.ts';

export class LeaseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'LeaseError';
  }
}

export interface LeaseStore {
  getRunner(runnerId: string): RunnerRecord | undefined;
  putRunner(runner: RunnerRecord): void;
  getLease(leaseId: string): LeaseRecord | undefined;
  putLease(lease: LeaseRecord): void;
}

export async function issueLease(
  store: LeaseStore,
  input: {
    runnerId: string;
    pledgeId: string;
    runId: string;
    manifest: ExecutionManifest;
    claimWindowSeconds?: number;
    seedHex?: string;
  },
): Promise<{ lease: ExecutionLease; token: string; signedManifest: SignedManifest }> {
  const runner = store.getRunner(input.runnerId);
  if (!runner) {
    throw new LeaseError('runner not found', 404, 'NOT_FOUND');
  }
  if (runner.status === 'REVOKED') {
    throw new LeaseError('runner is revoked', 403, 'REVOKED');
  }
  if (input.manifest.deployAllowed || input.manifest.autoMerge) {
    throw new LeaseError('deploy and auto-merge are forbidden', 400, 'POLICY_DENIED');
  }
  const signed = await signPayload(input.manifest, input.seedHex);
  const digest = await digestPayload(input.manifest);
  if (digest !== signed.digestSha256) {
    throw new LeaseError('manifest digest mismatch', 400, 'MANIFEST_MISMATCH');
  }
  const token = randomHex(32);
  const now = Date.now();
  const claimBy = new Date(now + (input.claimWindowSeconds ?? 300) * 1000).toISOString();
  const lease: ExecutionLease = {
    leaseId: newUuidV4(),
    runnerId: input.runnerId,
    pledgeId: input.pledgeId,
    runId: input.runId,
    manifestId: input.manifest.manifestId,
    manifestDigest: digest,
    tokenHash: await hashLeaseToken(token),
    issuedAt: new Date(now).toISOString(),
    claimBy,
    expiresAt: claimBy,
    revoked: false,
    claimed: false,
    encryptedSecrets: [],
  };
  const signedManifest: SignedManifest = {
    payload: input.manifest,
    digestSha256: signed.digestSha256,
    signatureHex: signed.signatureHex,
    publicKeyHex: signed.publicKeyHex,
    signedAt: signed.signedAt,
  };
  store.putLease({ ...lease, signedManifest });
  return { lease, token, signedManifest };
}

export async function claimLease(
  store: LeaseStore,
  input: { leaseId: string; runnerId: string; token: string; manifestDigest: string; now?: number },
): Promise<{ ok: true; leaseId: string }> {
  const runner = store.getRunner(input.runnerId);
  if (!runner) {
    throw new LeaseError('runner not found', 404, 'NOT_FOUND');
  }
  if (runner.status === 'REVOKED') {
    throw new LeaseError('runner is revoked', 403, 'REVOKED');
  }
  const lease = store.getLease(input.leaseId);
  if (!lease) {
    throw new LeaseError('lease not found', 404, 'NOT_FOUND');
  }
  if (lease.runnerId !== input.runnerId) {
    throw new LeaseError('lease belongs to a different runner', 403, 'FORBIDDEN');
  }
  if (lease.revoked) {
    throw new LeaseError('lease revoked', 410, 'REVOKED');
  }
  if (lease.claimed) {
    throw new LeaseError('lease already claimed', 409, 'LEASE_REPLAY');
  }
  const now = input.now ?? Date.now();
  if (Date.parse(lease.claimBy) <= now) {
    throw new LeaseError('lease claim window expired', 410, 'EXPIRED');
  }
  const tokenHash = await hashLeaseToken(input.token);
  if (tokenHash !== lease.tokenHash) {
    throw new LeaseError('lease token mismatch', 403, 'FORBIDDEN');
  }
  if (input.manifestDigest !== lease.manifestDigest) {
    throw new LeaseError('manifest digest mismatch', 409, 'MANIFEST_MISMATCH');
  }
  lease.claimed = true;
  store.putLease(lease);
  runner.status = 'BUSY';
  runner.lastSeenAt = new Date(now).toISOString();
  store.putRunner(runner);
  return { ok: true, leaseId: lease.leaseId };
}

export function pendingLeasesForRunner(store: { allLeases(): LeaseRecord[] }, runnerId: string): LeaseRecord[] {
  return store.allLeases().filter((lease) => lease.runnerId === runnerId && !lease.claimed && !lease.revoked);
}
