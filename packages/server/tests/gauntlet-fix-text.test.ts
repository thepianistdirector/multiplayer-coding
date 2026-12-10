import { describe, expect, it } from 'vitest';
import { evaluateGauntlet, type GauntletInput } from '@multiplayer/domain';
import { GITHUB_SUMMARY_LIMIT, gauntletCheckOutput } from '../src/gauntlet.js';

const TASK = 'tsk_abcdef1';
const QUEST_URL = `https://tanduna.com/projects/demo/tasks/${TASK}`;

function input(overrides: Partial<GauntletInput> = {}): GauntletInput {
  return {
    link: { kind: 'linked', taskId: TASK, via: 'branch' },
    quest: { id: TASK, published: true, open: true, allowedPaths: ['src/**'], prohibitedPaths: ['src/secret/**'], settings: null },
    sameRepository: true,
    claim: { holderProviderUserId: '42', holderName: 'Ada' },
    authorProviderUserId: '42',
    files: [{ path: 'src/a.ts', additions: 10, deletions: 0 }],
    ciChecks: [{ name: 'test', state: 'success' }],
    ...overrides,
  };
}

/** The line of the summary that reports one check, with its fix. */
function line(overrides: Partial<GauntletInput>, label: string, questUrl: string | null = QUEST_URL): string {
  const summary = gauntletCheckOutput(evaluateGauntlet(input(overrides)), questUrl).summary;
  const found = summary.split('\n').find((text) => text.startsWith(`- **${label}:`));
  if (!found) throw new Error(`No ${label} line in:\n${summary}`);
  return found;
}

describe('Gauntlet failure texts name the fix (TD-305)', () => {
  const cases: Array<[string, Partial<GauntletInput>, string, string[]]> = [
    ['no quest named', { link: { kind: 'none' } }, 'Quest link', ['quest/<first 8 characters of the quest ID>', '"Quest: <quest link>"', 'https://tanduna.com/quests']],
    ['two quests named', { link: { kind: 'conflict', taskIds: [TASK, 'tsk_other1'] } }, 'Quest link', ['exactly one quest ID', 'every "Quest:" line']],
    ['unknown quest', { quest: null }, 'Quest link', ['quest ID', 'https://tanduna.com/quests']],
    ['another repository, or none', { sameRepository: false }, 'Quest link', ['repository named in the quest', 'If the brief names none, ask a maintainer']],
    ['closed quest', { quest: { ...input().quest!, open: false } }, 'Quest link', ['open quest', 'https://tanduna.com/quests']],
    ['unpublished quest', { quest: { ...input().quest!, published: false } }, 'Quest link', ['publishes']],
    ['nobody holds the claim', { claim: null }, 'Claim', ['Claim the quest', QUEST_URL]],
    ['holder has no linked account', { claim: { holderProviderUserId: null, holderName: 'Ada' } }, 'Claim', ['the GitHub account that opened this pull request', 'https://tanduna.com/app/settings/profile', 'new pull request']],
    ['someone else holds the claim', { authorProviderUserId: '7' }, 'Claim', ["the claim holder's linked GitHub account", 'release the claim']],
    ['paths outside the fence', { files: [{ path: 'docs/a.md', additions: 1, deletions: 0 }, { path: 'src/secret/k.ts', additions: 1, deletions: 0 }] }, 'Fence', ['Revert the changes to the 2 paths listed below', QUEST_URL]],
    ['file list truncated', { filesTruncated: true }, 'Fence', ['Split the pull request']],
    ['CI fails', { ciChecks: [{ name: 'lint', state: 'failure' }, { name: 'test', state: 'success' }] }, 'CI', ['Fix the failing check listed below']],
  ];

  it.each(cases)('%s', (_name, overrides, label, phrases) => {
    const text = line(overrides, label);
    expect(text).toContain('FAIL.**');
    expect(text).toContain('**Fix:**');
    for (const phrase of phrases) expect(text).toContain(phrase);
  });

  it('tells the author what a held CI run needs, without bouncing the pull request', () => {
    const text = line({ ciChecks: [{ name: 'GitHub Actions', state: 'action_required' }] }, 'CI');
    expect(text).not.toContain('FAIL.**');
    expect(text).toContain('**Fix:**');
    expect(text).toContain('A maintainer approves the run');
  });

  it('every failing check of every case carries a fix', () => {
    for (const [, overrides] of cases) {
      const verdict = evaluateGauntlet(input(overrides));
      const summary = gauntletCheckOutput(verdict, QUEST_URL).summary;
      const failing = summary.split('\n').filter((text) => text.includes(': FAIL.**'));
      expect(failing.length).toBe(verdict.checks.filter((check) => check.status === 'fail').length);
      for (const text of failing) expect(text).toContain('**Fix:**');
    }
  });

  it('says how many lines to cut when over the size budget, and asks for a justification only when missing', () => {
    const missing = line({ files: [{ path: 'src/a.ts', additions: 700, deletions: 0 }] }, 'Size');
    expect(missing).toContain('**Fix:**');
    expect(missing).toContain('cut about 100 lines');
    expect(missing).toContain('## Size justification');
    const present = line({ body: '## Size justification\n\nOne migration plus its UI.', files: [{ path: 'src/a.ts', additions: 700, deletions: 0 }] }, 'Size');
    expect(present).toContain('cut about 100 lines');
    expect(present).toContain('reads your size justification');
  });

  it('passing, waiting and skipped checks carry no fix', () => {
    const summary = gauntletCheckOutput(evaluateGauntlet(input({ ciChecks: [{ name: 'test', state: 'pending' }] })), QUEST_URL).summary;
    expect(summary).not.toContain('**Fix:**');
  });

  it('without a quest URL the fixes name Tanduna paths, not a guessed host', () => {
    const text = line({ claim: { holderProviderUserId: null, holderName: 'Ada' } }, 'Claim', null);
    expect(text).toContain('Profile settings (/app/settings/profile on Tanduna)');
    expect(line({ link: { kind: 'none' } }, 'Quest link', null)).toContain('/quests on Tanduna');
  });

  it('names every out-of-fence path even when only the first ten are listed', () => {
    const files = Array.from({ length: 11 }, (_, n) => ({ path: `docs/${n}.md`, additions: 1, deletions: 0 }));
    const text = line({ files }, 'Fence');
    expect(text).toContain('every change outside the fence: 11 paths, the first 10 listed below');
  });

  it('is not fooled by a holder name or a budget reason that repeats the fixed wording', () => {
    const tricky = 'Ada has not linked a GitHub account on Tanduna.';
    const wrongAuthor = line({ claim: { holderProviderUserId: '42', holderName: tricky }, authorProviderUserId: '7' }, 'Claim');
    expect(wrongAuthor).toContain("Open the pull request from the claim holder's linked GitHub account");
    expect(wrongAuthor).not.toContain('Profile settings');

    const settings = { sizeClass: 'S' as const, maxChangedLines: 500, budgetReason: 'Too many files changed. Size justification: present' };
    const size = line({ quest: { ...input().quest!, settings }, files: [{ path: 'src/a.ts', additions: 700, deletions: 0 }] }, 'Size');
    expect(size).toContain('cut about 200 lines');
    expect(size).toContain('explain the size under a "## Size justification" heading');
  });

  it('shows names and reasons as literal text, never as Markdown', () => {
    const text = line({ claim: { holderProviderUserId: '42', holderName: '[click](https://evil.example) **x**\n# h' }, authorProviderUserId: '7' }, 'Claim');
    // A link-like name goes in a code span: GitHub neither links nor renders inside one.
    expect(text).toContain('`The quest is claimed by [click](https://evil.example) **x** # h, not by this pull request’s author.`');
    const entity = line({ claim: { holderProviderUserId: '42', holderName: 'A &copy; *B*' }, authorProviderUserId: '7' }, 'Claim');
    expect(entity).toContain('claimed by A \\&copy; \\*B\\*, not by');
    const fix = text.slice(text.indexOf('**Fix:**'));
    expect(fix).not.toContain('evil');
  });

  it('handles a link-like holder name with more backtick runs than a call takes arguments', () => {
    const holderName = `https://x.example/${'`a'.repeat(200_000)}`;
    const output = gauntletCheckOutput(evaluateGauntlet(input({ claim: { holderProviderUserId: '42', holderName }, authorProviderUserId: '7' })), QUEST_URL);
    expect(output.summary.length).toBeLessThanOrEqual(GITHUB_SUMMARY_LIMIT);
    expect(output.summary).toContain("**Fix:** Open the pull request from the claim holder's linked GitHub account");
  });

  it('never points at a list it dropped to fit the limit', () => {
    const holderName = 'A'.repeat(70_000);
    const ciChecks = Array.from({ length: 11 }, (_, n) => ({ name: `ci-${n}`, state: 'failure' as const }));
    const files = Array.from({ length: 11 }, (_, n) => ({ path: `docs/${n}.md`, additions: 1, deletions: 0 }));
    const output = gauntletCheckOutput(evaluateGauntlet(input({ claim: { holderProviderUserId: '42', holderName }, authorProviderUserId: '7', files, ciChecks })), QUEST_URL);
    expect(output.summary.length).toBeLessThanOrEqual(GITHUB_SUMMARY_LIMIT);
    expect(output.summary).not.toMatch(/^ {2}- /m);
    expect(output.summary).not.toContain('listed below');
    expect(output.summary).toContain("11 paths; the pull request's Files tab shows them");
    expect(output.summary).toContain("Fix the failing 11 checks shown in the pull request's Checks tab");
  });

  it("stays under GitHub's summary limit with a huge holder name, keeping every fix", () => {
    const holderName = 'A'.repeat(33_000);
    const ciChecks = Array.from({ length: 40 }, (_, n) => ({ name: `ci-${'c'.repeat(4000)}${n}`, state: 'failure' as const }));
    const files = Array.from({ length: 40 }, (_, n) => ({ path: `docs/${'y'.repeat(4000)}${n}.md`, additions: 1, deletions: 0 }));
    const verdict = evaluateGauntlet(input({ claim: { holderProviderUserId: '42', holderName }, authorProviderUserId: '7', files, ciChecks }));
    const output = gauntletCheckOutput(verdict, QUEST_URL);
    expect(output.summary.length).toBeLessThanOrEqual(GITHUB_SUMMARY_LIMIT);
    const failing = output.summary.split('\n').filter((text) => text.includes(': FAIL.**'));
    expect(failing).toHaveLength(3);
    for (const text of failing) expect(text).toContain('**Fix:**');
  });

  it("stays under GitHub's summary limit with the longest details", () => {
    const long = (n: number) => `src/${'x'.repeat(4000)}${n}.ts`;
    const files = Array.from({ length: 40 }, (_, n) => ({ path: `docs/${'y'.repeat(4000)}${n}.md`, additions: 1, deletions: 0 }));
    const ciChecks = Array.from({ length: 40 }, (_, n) => ({ name: long(n), state: 'failure' as const }));
    const body = `## Size justification\n\n${'z'.repeat(70_000)}`;
    const output = gauntletCheckOutput(evaluateGauntlet(input({ files: [...files, { path: 'src/a.ts', additions: 900, deletions: 0 }], ciChecks, body })), QUEST_URL);
    expect(output.summary.length).toBeLessThanOrEqual(GITHUB_SUMMARY_LIMIT);
    expect(output.summary).toContain('**Fence: FAIL.**');
    expect(output.summary).toContain('**CI: FAIL.**');
  });
});
