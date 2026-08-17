import { describe, expect, it } from 'vitest';
import { hashTaskRevision, type TaskRevisionFields } from '../src/task-revision.js';
import { invalidatePledgeOnRevisionChange } from '../src/pledge.js';
import { assertManifestMatch, claimLease, issueLeaseToken } from '../src/lease.js';
import { digestManifest, runnerMayAccessPath, runnerMayOpenNetwork } from '../src/manifest.js';
import { DomainError } from '../src/errors.js';
import { transitionRun } from '../src/state-machines.js';

const baseRevision = (over: Partial<TaskRevisionFields> = {}): TaskRevisionFields => ({
  title: 'Alien flora sim',
  goal: 'Simulate local flora',
  body: 'Implement deterministic flora ticks',
  acceptanceCriteria: ['unit tests pass', 'no network'],
  repositoryId: 'repo-1',
  baseSha: 'abc123',
  allowedPaths: ['src/**'],
  prohibitedPaths: ['.env', 'secrets/**'],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: ['workspace-write'],
  expectedArtifactType: 'pull_request',
  ...over,
});

describe('task revision, pledge, lease', () => {
  it('invalidates an unused pledge when acceptance criteria change', async () => {
    const hash4 = await hashTaskRevision(baseRevision());
    const hash5 = await hashTaskRevision(
      baseRevision({ acceptanceCriteria: ['unit tests pass', 'no network', 'docs updated'] }),
    );
    expect(hash4).not.toBe(hash5);
    expect(invalidatePledgeOnRevisionChange('ACCEPTED', hash4, hash5)).toBe('INVALIDATED');
    expect(invalidatePledgeOnRevisionChange('ACCEPTED', hash4, hash4)).toBe('ACCEPTED');
  });

  it('issues a single-use lease and rejects replay or mismatch', async () => {
    const { token, tokenHash } = await issueLeaseToken();
    const lease = {
      id: 'lease-1',
      pledgeId: 'pledge-1',
      runId: 'run-1',
      runnerId: 'runner-1',
      manifestId: 'man-1',
      manifestDigest: 'deadbeef',
      tokenHash,
      expiresAt: Date.now() + 60_000,
      claimedAt: null,
      revokedAt: null,
    };
    const claimed = await claimLease(lease, token, Date.now());
    expect(claimed.claimedAt).toBeTypeOf('number');
    await expect(claimLease(claimed, token, Date.now())).rejects.toMatchObject({
      code: 'LEASE_REPLAY',
    });
    await expect(claimLease(lease, '00'.repeat(32), Date.now())).rejects.toBeInstanceOf(DomainError);
  });

  it('refuses a mismatched manifest and prohibited filesystem/network', async () => {
    const manifest = {
      version: 1 as const,
      taskId: 't1',
      taskRevisionId: 'r4',
      taskRevisionHash: 'h4',
      projectId: 'p1',
      repositoryIdentity: 'org/neon',
      baseSha: 'abc',
      allowedPaths: ['src/**'],
      prohibitedPaths: ['secrets/**'],
      requiredTests: ['pnpm test'],
      permittedCommandPolicy: ['pnpm', 'cargo'],
      networkPolicy: 'restricted' as const,
      secretRefs: [],
      maxWallClockMs: 2 * 3600_000,
      maxAttempts: 2,
      checkpointIntervalMs: 600_000,
      expectedArtifacts: ['draft_pr'],
      authorizingUserId: 'bob',
      acceptedPledgeId: 'pledge-1',
      createdAt: 1,
    };
    const digest = await digestManifest(manifest);
    expect(() => assertManifestMatch(digest, 'ffff')).toThrow(DomainError);
    assertManifestMatch(digest, digest);
    expect(runnerMayAccessPath('src/flora.ts', manifest.allowedPaths, manifest.prohibitedPaths)).toBe(
      true,
    );
    expect(runnerMayAccessPath('secrets/prod.env', manifest.allowedPaths, manifest.prohibitedPaths)).toBe(
      false,
    );
    expect(runnerMayOpenNetwork('none', 'api.github.com')).toBe(false);
    expect(runnerMayOpenNetwork('restricted', 'evil.example')).toBe(false);
    expect(runnerMayOpenNetwork('restricted', 'api.github.com')).toBe(true);
    expect(runnerMayOpenNetwork('full', '169.254.169.254')).toBe(false);
  });

  it('moves a run to BLOCKED_PROVIDER_LIMIT without leaving the machine', () => {
    expect(transitionRun('RUNNING', 'BLOCKED_PROVIDER_LIMIT')).toBe('BLOCKED_PROVIDER_LIMIT');
    expect(() => transitionRun('COMPLETED', 'RUNNING')).toThrow(DomainError);
  });
});
