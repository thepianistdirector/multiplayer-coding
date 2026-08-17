import { canonicalize, sha256Hex } from './canonical.js';
import { DomainError } from './errors.js';
import { transitionPledge } from './state-machines.js';
import type { PledgeStatus } from './types.js';

export interface PledgePayload {
  pledgeId: string;
  runnerId: string;
  contributorId: string;
  taskId: string;
  taskRevisionId: string;
  taskRevisionHash: string;
  adapter: 'codex' | 'simulated';
  capabilityLabel: string;
  maxDurationMs: number;
  maxAttempts: number;
  checkpointIntervalMs: number;
  autoStart: boolean;
  workspaceWrite: boolean;
  networkPolicy: 'none' | 'restricted' | 'full';
  secretRefs: readonly string[];
  requiredManualApprovals: readonly string[];
  expiresAt: number;
  nonce: string;
}

export interface SignedPledge {
  payload: PledgePayload;
  signature: string;
  publicKey: string;
}

export async function hashPledgePayload(payload: PledgePayload): Promise<string> {
  return sha256Hex(canonicalize(payload));
}

export function invalidatePledgeOnRevisionChange(
  status: PledgeStatus,
  pledgedHash: string,
  currentHash: string,
): PledgeStatus {
  if (pledgedHash === currentHash) return status;
  if (status === 'COMPLETED' || status === 'FAILED' || status === 'REJECTED') return status;
  if (status === 'INVALIDATED' || status === 'REVOKED' || status === 'EXPIRED') return status;
  if (status === 'RUNNING') return status;
  return transitionPledge(status, 'INVALIDATED');
}

export function assertPledgeHashMatches(pledgedHash: string, currentHash: string): void {
  if (pledgedHash !== currentHash) {
    throw new DomainError('INVALID_STATE', 'Pledge is bound to a different task revision', {
      pledgedHash,
      currentHash,
    });
  }
}

export function canAutoStart(input: {
  autoStart: boolean;
  pledgedHash: string;
  currentHash: string;
  pledgeStatus: PledgeStatus;
  runnerOnline: boolean;
  runnerRevoked: boolean;
  userRevoked: boolean;
  policyAllows: boolean;
  hasCapacity: boolean;
  remainingManualApprovals: number;
  leaseUnexpired: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.autoStart) return { ok: false, reason: 'auto_start_disabled' };
  if (input.pledgedHash !== input.currentHash) return { ok: false, reason: 'revision_mismatch' };
  if (input.pledgeStatus !== 'ACCEPTED' && input.pledgeStatus !== 'LEASED') {
    return { ok: false, reason: `pledge_${input.pledgeStatus.toLowerCase()}` };
  }
  if (input.runnerRevoked) return { ok: false, reason: 'runner_revoked' };
  if (input.userRevoked) return { ok: false, reason: 'user_revoked' };
  if (!input.policyAllows) return { ok: false, reason: 'policy_denied' };
  if (!input.hasCapacity) return { ok: false, reason: 'no_capacity' };
  if (input.remainingManualApprovals > 0) return { ok: false, reason: 'manual_approval_required' };
  if (!input.leaseUnexpired) return { ok: false, reason: 'lease_expired' };
  if (!input.runnerOnline) return { ok: false, reason: 'runner_offline' };
  return { ok: true };
}
