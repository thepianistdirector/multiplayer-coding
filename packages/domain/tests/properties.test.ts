import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { hashTaskRevision, type TaskRevisionFields } from '../src/task-revision.js';
import { invalidatePledgeOnRevisionChange } from '../src/pledge.js';
import { applyLedgerEntry, sumLedger } from '../src/treasury.js';
import { transitionRun } from '../src/state-machines.js';
import { canEnumerateInSearch } from '../src/visibility.js';

const revisionArb: fc.Arbitrary<TaskRevisionFields> = fc.record({
  title: fc.string({ minLength: 1, maxLength: 40 }),
  goal: fc.string({ minLength: 1, maxLength: 40 }),
  body: fc.string({ minLength: 0, maxLength: 80 }),
  acceptanceCriteria: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 5 }),
  repositoryId: fc.constantFrom('repo', null),
  baseSha: fc.constantFrom('abc', 'def', null),
  allowedPaths: fc.array(fc.constantFrom('src/**', 'apps/**'), { maxLength: 2 }),
  prohibitedPaths: fc.array(fc.constantFrom('.env', 'secrets/**'), { maxLength: 2 }),
  requiredCommands: fc.array(fc.constantFrom('pnpm test', 'cargo test'), { maxLength: 2 }),
  networkPolicy: fc.constantFrom('none', 'restricted', 'full') as fc.Arbitrary<
    TaskRevisionFields['networkPolicy']
  >,
  secretScope: fc.array(fc.constantFrom('gh'), { maxLength: 1 }),
  maxExecutionPermissions: fc.array(fc.constantFrom('workspace-write'), { maxLength: 1 }),
  expectedArtifactType: fc.constantFrom('pull_request', null),
});

describe('properties', () => {
  it('any execution-relevant change invalidates an unused accepted pledge', async () => {
    await fc.assert(
      fc.asyncProperty(revisionArb, revisionArb, async (a, b) => {
        const ha = await hashTaskRevision(a);
        const hb = await hashTaskRevision(b);
        if (ha === hb) {
          expect(invalidatePledgeOnRevisionChange('ACCEPTED', ha, hb)).toBe('ACCEPTED');
        } else {
          expect(invalidatePledgeOnRevisionChange('ACCEPTED', ha, hb)).toBe('INVALIDATED');
        }
      }),
      { numRuns: 40 },
    );
  });

  it('ledger balance equals the sum of append-only entries', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 10_000 }), { maxLength: 20 }), (amounts) => {
        const entries = amounts.map((amountMicro, index) => ({
          id: String(index),
          accountId: 't',
          amountMicro,
          reason: 'credit',
          createdAt: index,
          actorUserId: null,
        }));
        expect(sumLedger(entries)).toBe(amounts.reduce((a, b) => a + b, 0));
      }),
    );
  });

  it('refuses a negative treasury balance', () => {
    expect(() => applyLedgerEntry(10, -11)).toThrow(/negative/);
  });

  it('private projects stay hidden across viewer combinations', () => {
    const project = {
      visibility: 'PRIVATE' as const,
      status: 'ACTIVE' as const,
      ownerUserId: 'owner',
      organizationId: 'org',
      memberUserIds: new Set(['owner', 'member']),
    };
    for (const userId of [null, 'stranger', 'spy']) {
      expect(canEnumerateInSearch(project, { userId })).toBe(false);
    }
    expect(canEnumerateInSearch(project, { userId: 'member' })).toBe(true);
  });

  it('terminal runs cannot restart', () => {
    for (const status of ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'LOST'] as const) {
      expect(() => transitionRun(status, 'RUNNING')).toThrow();
    }
  });
});
