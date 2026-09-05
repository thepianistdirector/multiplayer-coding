import type { MemoryStore } from './memory.ts';

export interface RunBinding {
  runId: string;
  runnerId: string;
  projectId: string;
}

/**
 * Resolve run authority from persisted leases. A run is unavailable when no
 * lease exists or when persisted leases disagree about its runner/project.
 */
export function resolveRunBinding(
  store: MemoryStore,
  runId: string,
  now = Date.now(),
): RunBinding | undefined {
  const candidates = store
    .allLeases()
    .filter(
      (lease) =>
        lease.runId === runId &&
        lease.claimed &&
        !lease.revoked &&
        Date.parse(lease.expiresAt) > now,
    );
  if (candidates.length !== 1) {
    return undefined;
  }

  const lease = candidates[0];
  const projectId = lease?.signedManifest?.payload?.projectId;
  if (!lease?.runnerId || !projectId) {
    return undefined;
  }
  return { runId, runnerId: lease.runnerId, projectId };
}

export function runIdsBoundToRunner(
  store: MemoryStore,
  runnerId: string,
  now = Date.now(),
): Set<string> {
  const runIds = new Set(store.allLeases().map((lease) => lease.runId));
  return new Set(
    [...runIds].filter((runId) => resolveRunBinding(store, runId, now)?.runnerId === runnerId),
  );
}

export function hasActiveClaimedLeaseForRunner(
  store: MemoryStore,
  runnerId: string,
  now = Date.now(),
): boolean {
  return store
    .allLeases()
    .some(
      (lease) =>
        lease.runnerId === runnerId &&
        lease.claimed &&
        !lease.revoked &&
        Date.parse(lease.expiresAt) > now,
    );
}
