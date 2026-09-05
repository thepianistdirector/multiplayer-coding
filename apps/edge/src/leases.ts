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
  allLeases(): LeaseRecord[];
}

export function isRunnerEligibleForNewWork(runner: RunnerRecord): boolean {
  return !runner.paused && (runner.status === 'ONLINE' || runner.status === 'DEGRADED');
}

function assertRunnerEligibleForNewWork(runner: RunnerRecord): void {
  if (runner.status === 'REVOKED') {
    throw new LeaseError('runner is revoked', 403, 'REVOKED');
  }
  if (runner.paused) {
    throw new LeaseError('runner is paused', 403, 'PAUSED');
  }
  if (!isRunnerEligibleForNewWork(runner)) {
    throw new LeaseError('runner is unavailable for new work', 409, 'RUNNER_UNAVAILABLE');
  }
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
    publicKeyHex?: string;
  },
): Promise<{ lease: ExecutionLease; token: string; signedManifest: SignedManifest }> {
  if (input.manifest.deployAllowed || input.manifest.autoMerge) {
    throw new LeaseError('deploy and auto-merge are forbidden', 400, 'POLICY_DENIED');
  }
  const claimWindowSeconds = input.claimWindowSeconds ?? 300;
  if (
    !Number.isSafeInteger(claimWindowSeconds) ||
    claimWindowSeconds <= 0 ||
    !Number.isSafeInteger(input.manifest.maxWallClockSeconds) ||
    input.manifest.maxWallClockSeconds <= 0
  ) {
    throw new LeaseError('invalid lease duration', 400, 'INVALID_INPUT');
  }
  const signed = await signPayload(input.manifest, input.seedHex, input.publicKeyHex);
  const digest = await digestPayload(input.manifest);
  if (digest !== signed.digestSha256) {
    throw new LeaseError('manifest digest mismatch', 400, 'MANIFEST_MISMATCH');
  }
  const token = randomHex(32);
  const tokenHash = await hashLeaseToken(token);
  const now = Date.now();
  const claimWindowMs = claimWindowSeconds * 1000;
  const runtimeMs = input.manifest.maxWallClockSeconds * 1000;
  const expiresAtMs = now + claimWindowMs + runtimeMs;
  if (
    !Number.isSafeInteger(claimWindowMs) ||
    !Number.isSafeInteger(runtimeMs) ||
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs > 8_640_000_000_000_000
  ) {
    throw new LeaseError('invalid lease duration', 400, 'INVALID_INPUT');
  }
  const claimBy = new Date(now + claimWindowMs).toISOString();
  const expiresAt = new Date(expiresAtMs).toISOString();
  const runner = store.getRunner(input.runnerId);
  if (!runner) {
    throw new LeaseError('runner not found', 404, 'NOT_FOUND');
  }
  const conflict = store.allLeases().some(
    (existing) =>
      !existing.revoked &&
      (existing.claimed
        ? Date.parse(existing.expiresAt) > now
        : Date.parse(existing.claimBy) > now) &&
      (existing.runId === input.runId || existing.pledgeId === input.pledgeId),
  );
  if (conflict) {
    throw new LeaseError('active lease conflicts with run or pledge', 409, 'LEASE_CONFLICT');
  }
  assertRunnerEligibleForNewWork(runner);
  const lease: ExecutionLease = {
    leaseId: newUuidV4(),
    runnerId: input.runnerId,
    pledgeId: input.pledgeId,
    runId: input.runId,
    manifestId: input.manifest.manifestId,
    manifestDigest: digest,
    tokenHash,
    issuedAt: new Date(now).toISOString(),
    claimBy,
    expiresAt,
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
  // Hash before reading mutable state. From the first store read through the
  // claimed mutation, this path is synchronous within the Durable Object turn.
  const tokenHash = await hashLeaseToken(input.token);
  const now = input.now ?? Date.now();
  const runner = store.getRunner(input.runnerId);
  if (!runner) {
    throw new LeaseError('runner not found', 404, 'NOT_FOUND');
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
    if (tokenHash !== lease.tokenHash) {
      throw new LeaseError('lease token mismatch', 403, 'FORBIDDEN');
    }
    if (input.manifestDigest !== lease.manifestDigest) {
      throw new LeaseError('manifest digest mismatch', 409, 'MANIFEST_MISMATCH');
    }
    if (Date.parse(lease.expiresAt) <= now) {
      throw new LeaseError('lease execution expired', 410, 'EXPIRED');
    }
    return { ok: true, leaseId: lease.leaseId };
  }
  assertRunnerEligibleForNewWork(runner);
  if (Date.parse(lease.claimBy) <= now) {
    throw new LeaseError('lease claim window expired', 410, 'EXPIRED');
  }
  if (tokenHash !== lease.tokenHash) {
    throw new LeaseError('lease token mismatch', 403, 'FORBIDDEN');
  }
  if (input.manifestDigest !== lease.manifestDigest) {
    throw new LeaseError('manifest digest mismatch', 409, 'MANIFEST_MISMATCH');
  }
  const runtimeSeconds = lease.signedManifest.payload.maxWallClockSeconds;
  const runtimeMs = runtimeSeconds * 1000;
  const issuedUpperBound = Date.parse(lease.expiresAt);
  const claimedExpiry = now + runtimeMs;
  if (
    !Number.isSafeInteger(runtimeSeconds) ||
    runtimeSeconds <= 0 ||
    !Number.isSafeInteger(runtimeMs) ||
    !Number.isSafeInteger(claimedExpiry) ||
    !Number.isFinite(issuedUpperBound)
  ) {
    throw new LeaseError('invalid lease duration', 400, 'INVALID_INPUT');
  }
  lease.claimed = true;
  lease.expiresAt = new Date(Math.min(claimedExpiry, issuedUpperBound)).toISOString();
  store.putLease(lease);
  runner.status = 'BUSY';
  runner.lastSeenAt = new Date(now).toISOString();
  store.putRunner(runner);
  return { ok: true, leaseId: lease.leaseId };
}

export function pendingLeasesForRunner(
  store: { allLeases(): LeaseRecord[] },
  runnerId: string,
  now = Date.now(),
): LeaseRecord[] {
  return store
    .allLeases()
    .filter(
      (lease) =>
        lease.runnerId === runnerId &&
        !lease.claimed &&
        !lease.revoked &&
        Date.parse(lease.claimBy) > now,
    );
}
