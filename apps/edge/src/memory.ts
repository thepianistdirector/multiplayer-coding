import type { PairingStore } from './pairing.ts';
import type { LeaseStore } from './leases.ts';
import type { LeaseRecord, PairingRecord, RunnerRecord } from './types.ts';

interface RateBucket {
  windowStart: number;
  count: number;
}

const WINDOW_MS = 10 * 60 * 1000;

export class MemoryStore implements PairingStore, LeaseStore {
  pairings = new Map<string, PairingRecord>();
  pairingsByHash = new Map<string, string>();
  runners = new Map<string, RunnerRecord>();
  leases = new Map<string, LeaseRecord>();
  rates = new Map<string, RateBucket>();
  /** In-memory only. Never persisted. Raw lease tokens are forgotten after claim/expiry. */
  leaseTokens = new Map<string, string>();
  runCancels = new Map<string, boolean>();

  getById(pairingId: string): PairingRecord | undefined {
    return this.pairings.get(pairingId);
  }

  getByCodeHash(codeHash: string): PairingRecord | undefined {
    const id = this.pairingsByHash.get(codeHash);
    return id ? this.pairings.get(id) : undefined;
  }

  put(record: PairingRecord): void {
    this.pairings.set(record.pairingId, record);
    this.pairingsByHash.set(record.codeHash, record.pairingId);
  }

  bumpRate(key: string, now: number): number {
    const current = this.rates.get(key);
    if (!current || now - current.windowStart > WINDOW_MS) {
      this.rates.set(key, { windowStart: now, count: 1 });
      return 1;
    }
    current.count += 1;
    return current.count;
  }

  getRunner(runnerId: string): RunnerRecord | undefined {
    return this.runners.get(runnerId);
  }

  putRunner(runner: RunnerRecord): void {
    this.runners.set(runner.runnerId, runner);
  }

  getLease(leaseId: string): LeaseRecord | undefined {
    return this.leases.get(leaseId);
  }

  putLease(lease: LeaseRecord): void {
    this.leases.set(lease.leaseId, lease);
  }

  allLeases(): LeaseRecord[] {
    return [...this.leases.values()];
  }

  findRunnerByTokenHash(tokenHash: string): RunnerRecord | undefined {
    return [...this.runners.values()].find((runner) => runner.tokenHash === tokenHash);
  }
}
