import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  GAUNTLET_SIZE_BUDGETS,
  evaluateGauntlet,
  gauntletBudget,
  isExcludedFromSize,
  parseSizeJustification,
  sizeBudgetNeedsReason,
  normalizeGauntletSettings,
  parseQuestLink,
  pathMatchesAny,
  questBranch,
  providerCheckState,
  type GauntletInput,
} from '../src/index.js';

const TASK = 'tsk_7bc433b02b9333efdb453c4f74979395';
const OTHER = 'tsk_9c242778eb2a645ae6c50b25e3c0ad56';

function input(overrides: Partial<GauntletInput> = {}): GauntletInput {
  return {
    link: { kind: 'linked', taskId: TASK, via: 'branch' },
    quest: { id: TASK, published: true, open: true, allowedPaths: ['src/**', 'docs/'], prohibitedPaths: ['.env', 'secrets/**'], settings: null },
    sameRepository: true,
    claim: { holderProviderUserId: '42', holderName: 'Ada' },
    authorProviderUserId: '42',
    files: [{ path: 'src/a.ts', additions: 10, deletions: 2 }],
    ciChecks: [{ name: 'test', state: 'success' }],
    ...overrides,
  };
}
const check = (verdict: ReturnType<typeof evaluateGauntlet>, key: string) => verdict.checks.find((item) => item.key === key)!;

describe('quest link', () => {
  it('reads the branch, the body, or both', () => {
    expect(parseQuestLink({ branch: `quest/${TASK}`, body: null })).toEqual({ kind: 'linked', taskId: TASK, via: 'branch' });
    expect(parseQuestLink({ branch: `quest/${TASK}-fix-parser`, body: '' })).toMatchObject({ taskId: TASK, via: 'branch' });
    expect(parseQuestLink({ branch: 'feature/x', body: `Fixes the parser.\n\nQuest: https://tanduna.dev/projects/p/tasks/${TASK}` })).toEqual({ kind: 'linked', taskId: TASK, via: 'body' });
    expect(parseQuestLink({ branch: 'feature/x', body: `task: ${TASK}` })).toMatchObject({ taskId: TASK, via: 'body' });
    expect(parseQuestLink({ branch: `quest/${TASK}`, body: `Quest: ${TASK}` })).toMatchObject({ taskId: TASK, via: 'both' });
  });

  it('reads the short branch name, which starts the quest ID', () => {
    const short = TASK.slice(0, 12);
    expect(questBranch(TASK)).toBe('quest/7bc433b0');
    expect(parseQuestLink({ branch: 'quest/7bc433b0', body: null })).toEqual({ kind: 'linked', taskId: short, via: 'branch', short: true });
    // Only the short branch is a start to look up; an ID written in the description is taken as written.
    expect(parseQuestLink({ branch: 'feature/x', body: `Quest: ${short}` })).toEqual({ kind: 'linked', taskId: short, via: 'body' });
    expect(parseQuestLink({ branch: 'quest/7bc433b0-fix-parser', body: null })).toMatchObject({ taskId: short });
    // Named twice, short in the branch and in full in the description: one quest.
    expect(parseQuestLink({ branch: 'quest/7bc433b0', body: `Quest: ${TASK}` })).toEqual({ kind: 'linked', taskId: TASK, via: 'both' });
    expect(parseQuestLink({ branch: 'quest/7bc433b0', body: `Quest: ${OTHER}` })).toMatchObject({ kind: 'conflict' });
    // Fewer than eight characters, or a plain word, names no quest.
    expect(parseQuestLink({ branch: 'quest/7bc433b', body: null })).toEqual({ kind: 'none' });
    expect(parseQuestLink({ branch: 'quest/add-parser', body: null })).toEqual({ kind: 'none' });
  });

  it('never guesses between two quests and ignores ids outside a Quest line', () => {
    expect(parseQuestLink({ branch: `quest/${TASK}`, body: `Quest: ${OTHER}` })).toEqual({ kind: 'conflict', taskIds: [TASK, OTHER].sort() });
    expect(parseQuestLink({ branch: 'main', body: `See ${TASK} for context` })).toEqual({ kind: 'none' });
    expect(parseQuestLink({ branch: `agent/${TASK}`, body: null })).toEqual({ kind: 'none' });
    expect(parseQuestLink({ branch: 'quest/tsk_', body: null })).toEqual({ kind: 'none' });
  });
});

describe('fence matching', () => {
  it('supports **, *, ? and directory prefixes', () => {
    expect(pathMatchesAny('src/a/b.ts', ['src/**'])).toBe(true);
    expect(pathMatchesAny('src', ['src/**'])).toBe(false);
    expect(pathMatchesAny('docs/bench/x.md', ['docs/'])).toBe(true);
    expect(pathMatchesAny('docs/bench/x.md', ['docs'])).toBe(true);
    expect(pathMatchesAny('docsx/a.md', ['docs'])).toBe(false);
    expect(pathMatchesAny('README.md', ['*.md'])).toBe(true);
    expect(pathMatchesAny('a/README.md', ['*.md'])).toBe(false);
    expect(pathMatchesAny('a/b/README.md', ['**/*.md'])).toBe(true);
    expect(pathMatchesAny('README.md', ['**/*.md'])).toBe(true);
    expect(pathMatchesAny('v1.ts', ['v?.ts'])).toBe(true);
    expect(pathMatchesAny('a+b(c).ts', ['a+b(c).ts'])).toBe(true);
    expect(pathMatchesAny('anything', [''])).toBe(false);
    expect(pathMatchesAny('x', ['**'])).toBe(true);
  });

  it('a literal pattern matches only itself and what is under it', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{1,6}(\/[a-z]{1,6}){0,2}$/), fc.stringMatching(/^[a-z]{1,6}$/), (dir, leaf) => {
        expect(pathMatchesAny(`${dir}/${leaf}`, [dir])).toBe(true);
        expect(pathMatchesAny(`${dir}${leaf}`, [dir])).toBe(false);
      }),
    );
  });
});

describe('size', () => {
  it('uses the class budget, or the maintainer override', () => {
    expect(GAUNTLET_SIZE_BUDGETS).toEqual({ S: 300, M: 600, L: 1200 });
    expect(gauntletBudget(null)).toBe(600);
    expect(gauntletBudget({ sizeClass: 'S', maxChangedLines: null, budgetReason: null })).toBe(300);
    expect(gauntletBudget({ sizeClass: 'S', maxChangedLines: 900, budgetReason: 'Large migration' })).toBe(900);
  });

  it('rejects malformed settings', () => {
    expect(normalizeGauntletSettings({ sizeClass: 'L' })).toEqual({ sizeClass: 'L', maxChangedLines: null, budgetReason: null });
    expect(normalizeGauntletSettings({ sizeClass: 'S', maxChangedLines: 900, budgetReason: '  Migration plus UI ' })).toEqual({
      sizeClass: 'S',
      maxChangedLines: 900,
      budgetReason: 'Migration plus UI',
    });
    expect(normalizeGauntletSettings({ sizeClass: 'S', budgetReason: 'x'.repeat(201) })).toBeNull();
    expect(normalizeGauntletSettings({ sizeClass: 'S', budgetReason: 'two\nlines' })).toBeNull();
    expect(normalizeGauntletSettings({ sizeClass: 'XL' })).toBeNull();
    expect(normalizeGauntletSettings({ sizeClass: 'M', maxChangedLines: 0 })).toBeNull();
    expect(normalizeGauntletSettings({ sizeClass: 'M', maxChangedLines: 1.5 })).toBeNull();
    expect(normalizeGauntletSettings({ sizeClass: 'M', maxChangedLines: 20_001 })).toBeNull();
    expect(normalizeGauntletSettings([])).toBeNull();
    expect(normalizeGauntletSettings(null)).toBeNull();
  });

  it('does not count lockfiles or generated output', () => {
    expect(isExcludedFromSize('pnpm-lock.yaml')).toBe(true);
    expect(isExcludedFromSize('crates/x/Cargo.lock')).toBe(true);
    expect(isExcludedFromSize('public/app.min.js')).toBe(true);
    expect(isExcludedFromSize('src/__snapshots__/a.snap')).toBe(true);
    expect(isExcludedFromSize('src/lock.ts')).toBe(false);
    const verdict = evaluateGauntlet(
      input({
        quest: { ...input().quest!, allowedPaths: ['**'] },
        files: [
          { path: 'pnpm-lock.yaml', additions: 5000, deletions: 3000 },
          { path: 'src/a.ts', additions: 300, deletions: 300 },
        ],
      }),
    );
    expect(verdict.changedLines).toBe(600);
    expect(check(verdict, 'size').status).toBe('pass');
    expect(check(verdict, 'size').summary).toContain('1 lockfile or generated file not counted');
  });

  it('bounces a file list the provider truncated through the fence, never through size', () => {
    const verdict = evaluateGauntlet(input({ filesTruncated: true }));
    expect(verdict.status).toBe('BOUNCED');
    expect(check(verdict, 'size')).toMatchObject({ status: 'warn' });
    expect(check(verdict, 'size').summary).toMatch(/Too many files/);
    // Paths past the list were never seen, so the fence cannot claim every change is inside it.
    expect(check(verdict, 'fence')).toMatchObject({ status: 'fail', summary: 'Too many files changed to check the fence in full.' });
  });

  it('warns one line over the budget, never bounces, and passes exactly at it', () => {
    const at = evaluateGauntlet(input({ files: [{ path: 'src/a.ts', additions: 600, deletions: 0 }] }));
    const over = evaluateGauntlet(input({ files: [{ path: 'src/a.ts', additions: 600, deletions: 1 }] }));
    expect(at.status).toBe('PASSED');
    expect(check(at, 'size').status).toBe('pass');
    // Over budget is a warning for the reviewer (owner decision 2026-12-09): the other checks decide.
    expect(over.status).toBe('PASSED');
    expect(check(over, 'size')).toMatchObject({ status: 'warn', details: [] });
    expect(check(over, 'size').summary).toMatch(/601 changed lines; the budget is 600\. Size justification: missing\./);
    const pending = evaluateGauntlet(input({ files: [{ path: 'src/a.ts', additions: 601, deletions: 0 }], ciChecks: [{ name: 'test', state: 'pending' }] }));
    expect(pending.status).toBe('PENDING');
  });

  it('quotes the size justification from the pull request description', () => {
    const body = 'Quest: tsk_abcdef1\n\n## Size justification\n\nThe migration and its readers must land together.\nSplitting leaves a column nobody writes.\nThird line.\nFourth line.\n\n## Testing\npnpm test';
    const verdict = evaluateGauntlet(input({ body, files: [{ path: 'src/a.ts', additions: 900, deletions: 0 }] }));
    expect(verdict.status).toBe('PASSED');
    expect(check(verdict, 'size').summary).toMatch(/Size justification: present\.$/);
    expect(check(verdict, 'size').details).toEqual([
      'The migration and its readers must land together.',
      'Splitting leaves a column nobody writes.',
      'Third line.',
      '…',
    ]);
  });

  it('finds the justification heading at level 2 or 3, ignoring case, and treats an empty section as missing', () => {
    expect(parseSizeJustification('### size Justification\nWhy: one migration.')).toBe('Why: one migration.');
    expect(parseSizeJustification('## Size justification\n\n## Testing\nok')).toBeNull();
    expect(parseSizeJustification('# Size justification\nnot a section heading level we read')).toBeNull();
    expect(parseSizeJustification(null)).toBeNull();
    expect(parseSizeJustification('Size justification: inline text')).toBeNull();
    // A heading shown inside fenced code is an example, not the section; ATX needs a space after the hashes.
    expect(parseSizeJustification('Template:\n```md\n## Size justification\nwhy\n```')).toBeNull();
    expect(parseSizeJustification('##Size justification\nnot a heading')).toBeNull();
    expect(parseSizeJustification('  ## Size justification\nIndented heading counts.')).toBe('Indented heading counts.');
    // A one-line ```span``` is inline code, not a fence: the heading below it still counts.
    expect(parseSizeJustification('```example```\n## Size justification\nOne migration.')).toBe('One migration.');
    // A heading inside fenced code within the section does not end it.
    expect(parseSizeJustification('## Size justification\nWhy:\n~~~\n# not a heading\n~~~\nDone.\n## Testing\nok')).toBe('Why:\n~~~\n# not a heading\n~~~\nDone.');
  });

  it('names the budget raised in plan review and its reason', () => {
    const verdict = evaluateGauntlet(
      input({
        quest: { ...input().quest!, settings: { sizeClass: 'M', maxChangedLines: 900, budgetReason: 'Migration plus UI' } },
        files: [{ path: 'src/a.ts', additions: 400, deletions: 0 }],
      }),
    );
    expect(check(verdict, 'size').summary).toBe('400 of 900 changed lines. Budget raised from M: Migration plus UI.');
  });
});

describe('budget reason', () => {
  it('is required only when the budget is raised above the size type', () => {
    expect(sizeBudgetNeedsReason({ sizeClass: 'S', maxChangedLines: 301, budgetReason: null })).toBe(true);
    expect(sizeBudgetNeedsReason({ sizeClass: 'S', maxChangedLines: 301, budgetReason: 'Migration plus UI' })).toBe(false);
    expect(sizeBudgetNeedsReason({ sizeClass: 'S', maxChangedLines: 300, budgetReason: null })).toBe(false);
    expect(sizeBudgetNeedsReason({ sizeClass: 'L', maxChangedLines: 200, budgetReason: null })).toBe(false);
    expect(sizeBudgetNeedsReason({ sizeClass: 'M', maxChangedLines: null, budgetReason: null })).toBe(false);
  });
});

describe('verdict', () => {
  it('passes a linked, claimed, fenced, small pull request with green CI', () => {
    const verdict = evaluateGauntlet(input());
    expect(verdict.status).toBe('PASSED');
    expect(verdict.checks.map((item) => [item.key, item.status])).toEqual([
      ['link', 'pass'],
      ['claim', 'pass'],
      ['fence', 'pass'],
      ['size', 'pass'],
      ['ci', 'pass'],
    ]);
  });

  it('bounces an unlinked pull request and skips the contract checks', () => {
    const verdict = evaluateGauntlet(input({ link: { kind: 'none' }, quest: null }));
    expect(verdict.status).toBe('BOUNCED');
    expect(check(verdict, 'link').summary).toMatch(/quest\/1a2b3c4d.*Quest: <link>/);
    expect(check(verdict, 'claim').status).toBe('skip');
    expect(check(verdict, 'fence').status).toBe('skip');
  });

  it('bounces a conflict, a missing quest, another repository, and an unpublished or closed quest', () => {
    expect(evaluateGauntlet(input({ link: { kind: 'conflict', taskIds: [TASK, OTHER] } })).status).toBe('BOUNCED');
    expect(check(evaluateGauntlet(input({ quest: null })), 'link').summary).toMatch(/does not exist/);
    expect(check(evaluateGauntlet(input({ sameRepository: false })), 'link').summary).toBe('This quest is not linked to this repository.');
    expect(check(evaluateGauntlet(input({ quest: { ...input().quest!, published: false } })), 'link').summary).toMatch(/not published/);
    expect(check(evaluateGauntlet(input({ quest: { ...input().quest!, open: false } })), 'link').summary).toMatch(/closed/);
  });

  it('requires the author to hold the claim through a linked account', () => {
    expect(check(evaluateGauntlet(input({ claim: null })), 'claim').summary).toMatch(/Claim the quest/);
    expect(check(evaluateGauntlet(input({ claim: { holderProviderUserId: null, holderName: 'Ada' } })), 'claim').summary).toMatch(/has not linked a GitHub account/);
    const stranger = evaluateGauntlet(input({ authorProviderUserId: '7' }));
    expect(stranger.status).toBe('BOUNCED');
    expect(check(stranger, 'claim').summary).toMatch(/claimed by Ada/);
  });

  it('bounces paths outside the fence, prohibited paths, and both sides of a rename', () => {
    const verdict = evaluateGauntlet(
      input({
        files: [
          { path: 'src/a.ts', additions: 1, deletions: 0 },
          { path: 'package.json', additions: 1, deletions: 0 },
          { path: 'src/moved.ts', previousPath: 'lib/old.ts', additions: 0, deletions: 0 },
          { path: '.env', additions: 1, deletions: 0 },
        ],
      }),
    );
    expect(verdict.status).toBe('BOUNCED');
    expect(check(verdict, 'fence').details).toEqual(['.env', 'lib/old.ts', 'package.json']);
  });

  it('prohibited paths win even when allowed paths are empty', () => {
    const verdict = evaluateGauntlet(input({ quest: { ...input().quest!, allowedPaths: [] }, files: [{ path: 'secrets/k', additions: 1, deletions: 0 }] }));
    expect(check(verdict, 'fence').status).toBe('fail');
    expect(check(evaluateGauntlet(input({ quest: { ...input().quest!, allowedPaths: [] }, files: [{ path: 'any/where.ts', additions: 1, deletions: 0 }] })), 'fence').status).toBe('pass');
  });

  it('caps long detail lists', () => {
    const files = Array.from({ length: 14 }, (_, i) => ({ path: `out/${String(i).padStart(2, '0')}.ts`, additions: 1, deletions: 0 }));
    const details = check(evaluateGauntlet(input({ files })), 'fence').details;
    expect(details).toHaveLength(11);
    expect(details.at(-1)).toBe('…and 4 more');
  });

  it('waits for CI, bounces on failing CI, and does not punish a repository without CI', () => {
    const pending = evaluateGauntlet(input({ ciChecks: [{ name: 'test', state: 'pending' }, { name: 'lint', state: 'success' }] }));
    expect(pending.status).toBe('PENDING');
    expect(check(pending, 'ci').details).toEqual(['test']);
    const failing = evaluateGauntlet(input({ ciChecks: [{ name: 'test', state: 'pending' }, { name: 'lint', state: 'failure' }] }));
    expect(failing.status).toBe('BOUNCED');
    expect(check(failing, 'ci').details).toEqual(['lint']);
    const none = evaluateGauntlet(input({ ciChecks: [] }));
    expect(none.status).toBe('PASSED');
    expect(check(none, 'ci')).toMatchObject({ status: 'skip', summary: 'No CI checks reported for this commit.' });
    expect(evaluateGauntlet(input({ ciChecks: [{ name: 'docs', state: 'neutral' }] })).status).toBe('PASSED');
  });

  it('a contract failure outranks pending CI', () => {
    const verdict = evaluateGauntlet(input({ authorProviderUserId: '7', ciChecks: [{ name: 'test', state: 'pending' }] }));
    expect(verdict.status).toBe('BOUNCED');
  });

  it('is BOUNCED exactly when some check fails', () => {
    const state = fc.constantFrom('pending', 'success', 'failure', 'neutral') as fc.Arbitrary<'pending' | 'success' | 'failure' | 'neutral'>;
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 0, max: 1500 }),
        fc.array(fc.record({ name: fc.string({ minLength: 1, maxLength: 5 }), state }), { maxLength: 4 }),
        (sameAuthor, inFence, lines, ciChecks) => {
          const verdict = evaluateGauntlet(
            input({ authorProviderUserId: sameAuthor ? '42' : '7', files: [{ path: inFence ? 'src/a.ts' : 'b.ts', additions: lines, deletions: 0 }], ciChecks }),
          );
          const fails = verdict.checks.some((item) => item.status === 'fail');
          expect(verdict.status === 'BOUNCED').toBe(fails);
          // Size never bounces (owner decision 2026-12-09): over the budget is a warning for the reviewer.
          expect(fails).toBe(!sameAuthor || !inFence || ciChecks.some((item) => item.state === 'failure'));
          expect(verdict.checks.find((item) => item.key === 'size')!.status).toBe(lines > 600 ? 'warn' : 'pass');
        },
      ),
    );
  });
});

describe('provider check state', () => {
  it('maps check runs and statuses', () => {
    expect(providerCheckState('queued', null)).toBe('pending');
    expect(providerCheckState('in_progress', null)).toBe('pending');
    expect(providerCheckState('completed', 'success')).toBe('success');
    expect(providerCheckState('completed', 'skipped')).toBe('neutral');
    expect(providerCheckState('completed', 'neutral')).toBe('neutral');
    for (const conclusion of ['failure', 'cancelled', 'timed_out', 'startup_failure', 'stale']) {
      expect(providerCheckState('completed', conclusion)).toBe('failure');
    }
    // A run held for a maintainer's approval, or for something the author must do, has not failed.
    expect(providerCheckState('completed', 'action_required')).toBe('action_required');
    // `waiting` is GitHub's status for a job held by a deployment protection rule.
    expect(providerCheckState('waiting', null)).toBe('action_required');
    expect(providerCheckState('completed', null)).toBe('pending');
  });
});

describe('reason codes', () => {
  const reason = (overrides: Partial<GauntletInput>, key: string) => check(evaluateGauntlet(input(overrides)), key).reason;

  it('says why each check did not pass', () => {
    const quest = input().quest!;
    const big = [{ path: 'src/a.ts', additions: 700, deletions: 0 }];
    expect(reason({ link: { kind: 'none' }, quest: null }, 'link')).toBe('no_quest');
    expect(reason({ link: { kind: 'conflict', taskIds: [TASK, OTHER] }, quest: null }, 'link')).toBe('several_quests');
    expect(reason({ quest: null }, 'link')).toBe('unknown_quest');
    expect(reason({ sameRepository: false }, 'link')).toBe('other_repository');
    expect(reason({ quest: { ...quest, open: false } }, 'link')).toBe('quest_closed');
    expect(reason({ quest: { ...quest, published: false } }, 'link')).toBe('quest_unpublished');
    expect(reason({ claim: null }, 'claim')).toBe('no_claim');
    expect(reason({ claim: { holderProviderUserId: null, holderName: 'Ada' } }, 'claim')).toBe('claimer_not_linked');
    expect(reason({ authorProviderUserId: '7' }, 'claim')).toBe('claimed_by_other');
    expect(reason({ files: [{ path: 'other/x.ts', additions: 1, deletions: 0 }] }, 'fence')).toBe('outside_fence');
    expect(reason({ filesTruncated: true }, 'fence')).toBe('fence_uncountable');
    expect(reason({ filesTruncated: true }, 'size')).toBe('size_uncountable');
    expect(reason({ files: big }, 'size')).toBe('over_budget');
    expect(reason({ files: big, body: '## Size justification\nA generated table.' }, 'size')).toBe('over_budget_explained');
    expect(reason({ ciChecks: [{ name: 'test', state: 'failure' }] }, 'ci')).toBe('ci_failed');
    expect(evaluateGauntlet(input()).checks.map((item) => item.reason)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('waits, and does not bounce, while CI needs an approval or an action', () => {
    const verdict = evaluateGauntlet(input({ ciChecks: [{ name: 'test', state: 'action_required' }, { name: 'lint', state: 'success' }] }));
    expect(verdict.status).toBe('PENDING');
    expect(check(verdict, 'ci')).toMatchObject({ status: 'pending', reason: 'ci_needs_action', details: ['test'] });
  });
});
