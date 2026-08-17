import { describe, expect, it } from 'vitest';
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
    const neon = app.db.projects.find((p) => p.slug === 'neon-colony')!;
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const pledge = app.offerPledge('usr_alice', {
      taskId: 'tsk_flora',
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
    const neon = app.db.projects.find((p) => p.slug === 'neon-colony')!;
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const pledge = app.offerPledge('usr_alice', {
      taskId: 'tsk_flora',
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
    expect(app.db.runs.find((run) => run.id === accepted.run.id)?.checkpoint).toBe('provider-limit');
  });
});
