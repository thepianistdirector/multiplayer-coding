import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { seedApp } from '@multiplayer/server';
import {
  assertNoSecretsInPayload,
  executeCodexAdapter,
  executeSimulatedRun,
  parseProviderLimit,
} from '../src/index.js';

describe('runner protocol and Codex adapter', () => {
  it('runs the simulated adapter end to end without credential fields', async () => {
    const app = await seedApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
    const flora = tasks.find((task) => task.title.toLowerCase().includes('flora'));
    if (!flora) throw new Error('seed flora task missing');
    const pledge = await app.offerPledge('usr_alice', {
      taskId: flora.id,
      runnerId: runner.id,
      adapter: 'simulated',
      capabilityLabel: 'sim',
      maxDurationMs: 1000,
      maxAttempts: 1,
      autoStart: true,
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: 'sig',
    });
    const accepted = await app.acceptPledge('usr_bob', pledge.id);
    const detect = vi.fn(async () => ({ available: true, binary: '/usr/bin/codex', version: 'test' }));
    const invoke = vi.fn(async () => ({ output: 'done' }));
    const changedManifest = { ...accepted.manifest.manifest, allowedPaths: ['outside'] };
    await expect(executeCodexAdapter(app, {
      runnerId: runner.id, token: accepted.token, manifest: changedManifest,
      digest: accepted.manifest.digest, detect, invoke,
    })).rejects.toThrow();
    expect(detect).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    const result = await executeSimulatedRun(app, {
      runnerId: runner.id,
      token: accepted.token,
      manifest: accepted.manifest.manifest,
      digest: accepted.manifest.digest,
    });
    expect(result.status).toBe('COMPLETED');
    expect(result.events).toContain('pr.draft');
    expect(() =>
      assertNoSecretsInPayload({ runnerId: runner.id, chatgpt: 'cookie' }),
    ).toThrow(DomainError);
  });

  it('detects provider limits on the real Codex adapter surface', async () => {
    const app = await seedApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
    const flora = tasks.find((task) => task.title.toLowerCase().includes('flora'));
    if (!flora) throw new Error('seed flora task missing');
    const pledge = await app.offerPledge('usr_alice', {
      taskId: flora.id,
      runnerId: runner.id,
      adapter: 'codex',
      capabilityLabel: 'codex',
      maxDurationMs: 1000,
      maxAttempts: 1,
      autoStart: true,
      workspaceWrite: true,
      networkPolicy: 'none',
      signature: 'sig',
    });
    const accepted = await app.acceptPledge('usr_bob', pledge.id);
    const result = await executeCodexAdapter(app, {
      runnerId: runner.id,
      token: accepted.token,
      manifest: accepted.manifest.manifest,
      digest: accepted.manifest.digest,
      detect: async () => ({ available: true, binary: '/usr/bin/codex', version: 'test' }),
      invoke: async () => ({ output: 'Error: usage limit reached for this plan' }),
    });
    expect(parseProviderLimit('usage limit reached')).toBe(true);
    expect(result.status).toBe('BLOCKED_PROVIDER_LIMIT');
    expect(result.usedSimulatedFallback).toBe(false);
    const blocked = await app.getScopedRun('neon-colony', accepted.run.id, 'usr_bob');
    expect(blocked.run.checkpoint).toBe('provider-limit');
  });
});
