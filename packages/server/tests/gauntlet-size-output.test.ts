import { describe, expect, it } from 'vitest';
import { evaluateGauntlet, type GauntletInput } from '@multiplayer/domain';
import { gauntletCheckOutput } from '../src/gauntlet.js';
import { hydrateDatabase } from '../src/models.js';

const TASK = 'tsk_abcdef1';

function input(overrides: Partial<GauntletInput> = {}): GauntletInput {
  return {
    link: { kind: 'linked', taskId: TASK, via: 'branch' },
    quest: { id: TASK, published: true, open: true, allowedPaths: ['src/**'], prohibitedPaths: [], settings: null },
    sameRepository: true,
    claim: { holderProviderUserId: '42', holderName: 'Ada' },
    authorProviderUserId: '42',
    files: [{ path: 'src/a.ts', additions: 10, deletions: 0 }],
    ciChecks: [{ name: 'test', state: 'success' }],
    ...overrides,
  };
}

describe('Gauntlet size output', () => {
  it('asks the reviewer to weigh the justification only when the counted lines are over budget', () => {
    const over = gauntletCheckOutput(evaluateGauntlet(input({ files: [{ path: 'src/a.ts', additions: 700, deletions: 0 }] })), null);
    expect(over.summary).toContain('**Size: warning.** 700 changed lines; the budget is 600.');
    expect(over.summary).toContain('The reviewer checks the "## Size justification" section');

    // A truncated list fails the fence; its partial count is not an overrun, so no overrun instruction.
    const truncated = gauntletCheckOutput(evaluateGauntlet(input({ filesTruncated: true })), null);
    expect(truncated.summary).toContain('**Size: warning.** Too many files changed to count in full');
    expect(truncated.summary).not.toContain('The reviewer checks the "## Size justification" section');
  });

  it('quotes the justification literally, backticks included', () => {
    const body = '## Size justification\n\nRun `pnpm test` after the ``migration``.\n`edge` case';
    const output = gauntletCheckOutput(evaluateGauntlet(input({ body, files: [{ path: 'src/a.ts', additions: 700, deletions: 0 }] })), null);
    expect(output.summary).toContain('  - ```Run `pnpm test` after the ``migration``.```');
    expect(output.summary).toContain('  - `` `edge` case ``');
  });
});

describe('file-backed Gauntlet settings saved before the budget reason', () => {
  it('load with no reason and keep their budget', () => {
    const legacy = { taskId: TASK, projectId: 'prj_1', settings: { sizeClass: 'S', maxChangedLines: 900 }, updatedBy: 'usr_1', updatedAt: 1 };
    const db = hydrateDatabase({ questGauntletSettings: [legacy] } as never);
    expect(db.questGauntletSettings[0]!.settings).toEqual({ sizeClass: 'S', maxChangedLines: 900, budgetReason: null });
  });
});
