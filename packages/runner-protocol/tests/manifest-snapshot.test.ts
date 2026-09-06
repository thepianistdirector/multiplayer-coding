import { describe, expect, it, vi } from 'vitest';
import { digestManifest, type ExecutionManifest } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { executeCodexAdapter, executeSimulatedRun } from '../src/index.js';

function manifest(): ExecutionManifest {
  return {
    version: 1,
    taskId: 'task', taskRevisionId: 'revision', taskRevisionHash: 'revision-hash',
    projectId: 'project', repositoryIdentity: null, baseSha: null,
    allowedPaths: ['src/**'], prohibitedPaths: ['private/**'], requiredTests: ['test'],
    permittedCommandPolicy: ['test'], networkPolicy: 'none', secretRefs: [],
    maxWallClockMs: 1000, maxAttempts: 1, checkpointIntervalMs: 100,
    expectedArtifacts: ['draft_pr'], authorizingUserId: 'owner', acceptedPledgeId: 'pledge',
    createdAt: 1,
  };
}
function host() {
  const calls = {
    claimLease: vi.fn(async () => ({ run: { id: 'run', projectId: 'project' } })),
    markRunRunning: vi.fn(async () => undefined),
    appendRunEvent: vi.fn(async () => undefined),
    checkpointRun: vi.fn(async () => undefined),
    completeSimulatedRun: vi.fn(async () => ({ run: { status: 'COMPLETED' } })),
    searchProjects: vi.fn(async () => []),
  };
  return { calls, app: calls as unknown as AppContract };
}

describe('verified runner delivery snapshot', () => {
  it('invokes the exact verified manifest even if its caller changes input during detection', async () => {
    const { app, calls } = host();
    const original = manifest();
    const digest = await digestManifest(original);
    const input = { runnerId: 'runner', token: 'lease', digest, manifest: structuredClone(original) };
    const invoke = vi.fn(async (_binary: string, received: ExecutionManifest) => {
      expect(received).toEqual(original);
      expect(await digestManifest(received)).toBe(digest);
      return { output: 'done' };
    });
    const result = await executeCodexAdapter(app, {
      ...input,
      detect: async () => {
        input.manifest.allowedPaths = ['outside/**'];
        input.manifest.networkPolicy = 'full';
        input.manifest.secretRefs = ['unapproved'];
        await Promise.resolve();
        return { available: true, binary: '/fixture/codex', version: 'fixture' };
      },
      invoke,
    });
    expect(result).toEqual({ status: 'COMPLETED', usedSimulatedFallback: false });
    expect(invoke).toHaveBeenCalledOnce();
    expect(calls.claimLease).toHaveBeenCalledWith('runner', 'lease', digest);
    expect(calls.completeSimulatedRun).toHaveBeenCalledWith('run', 'lease');
  });

  it('keeps delivery identity and manifest stable through simulated fallback', async () => {
    const { app, calls } = host();
    const original = manifest();
    const digest = await digestManifest(original);
    const input: Parameters<typeof executeCodexAdapter>[1] = {
      runnerId: 'runner', token: 'lease', digest, manifest: structuredClone(original),
      detect: async () => {
        input.runnerId = 'other-runner'; input.token = 'other-lease'; input.digest = 'other-digest';
        input.manifest.allowedPaths = ['outside/**'];
        return { available: false, binary: null, version: null };
      },
    };
    expect(await executeCodexAdapter(app, input)).toEqual({ status: 'COMPLETED', usedSimulatedFallback: true });
    expect(calls.claimLease).toHaveBeenCalledWith('runner', 'lease', digest);
    expect(calls.markRunRunning).toHaveBeenCalledWith('run', 'lease');
    expect(calls.completeSimulatedRun).toHaveBeenCalledWith('run', 'lease');
  });

  it('pins simulated lease fields before the asynchronous digest calculation', async () => {
    const { app, calls } = host();
    const original = manifest();
    const digest = await digestManifest(original);
    const input = { runnerId: 'runner', token: 'lease', digest, manifest: structuredClone(original) };
    const pending = executeSimulatedRun(app, input);
    input.runnerId = 'other-runner'; input.token = 'other-lease'; input.digest = 'other-digest';
    input.manifest.taskId = 'other-task';
    expect(await pending).toEqual({ status: 'COMPLETED', events: [] });
    expect(calls.claimLease).toHaveBeenCalledWith('runner', 'lease', digest);
    expect(calls.checkpointRun).toHaveBeenCalledWith('run', 'workspace-ready', 'lease');
    expect(calls.completeSimulatedRun).toHaveBeenCalledWith('run', 'lease');
  });
});
