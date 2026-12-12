import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { GauntletPullView, QuestGauntletView } from '@multiplayer/server';
import { QuestGauntlet, gauntletNotice } from '../components/tanduna/QuestGauntlet';

const TASK = 'tsk_7bc433b02b9333efdb453c4f74979395';

function pull(over: Partial<GauntletPullView> = {}): GauntletPullView {
  return {
    number: 7,
    title: 'Fix the parser',
    htmlUrl: 'https://github.com/octo/project/pull/7',
    pullState: 'open',
    draft: false,
    headSha: 'a'.repeat(40),
    authorLogin: 'mia',
    status: 'PASSED',
    checks: [],
    changedLines: 24,
    budget: 600,
    evaluatedAt: 1,
    publishState: 'PUBLISHED',
    updatedAt: 1,
    ...over,
  };
}

function view(over: Partial<QuestGauntletView> = {}): QuestGauntletView {
  const activity = {
    total: 0, open: 0, drafts: 0, merged: 0, closed: 0, authors: 0, unknownAuthors: 0,
    openPassed: 0, reviewable: 0, oldestPass: null, ciPassed: 0, openBounced: 0, mergedReference: null,
  };
  return { taskId: TASK, activity, settings: { sizeClass: 'M', maxChangedLines: null, budgetReason: null }, isDefault: true, budget: 600, canManage: false, pulls: [], ...over };
}

const action = async () => {};
const render = (v: QuestGauntletView, notice = gauntletNotice(undefined), withAction = true) =>
  renderToStaticMarkup(
    createElement(QuestGauntlet, {
      view: v,
      projectSlug: 'motion-foundry',
      taskId: TASK,
      questUrl: `https://tanduna.test/projects/motion-foundry/quests/${TASK}`,
      allowedPaths: ['src/export/**'],
      notice,
      ...(withAction ? { saveAction: action } : {}),
    }),
  );

beforeAll(() => {
  vi.stubGlobal('React', React);
});

describe('quest Gauntlet section', () => {
  it('states the five rules with this quest’s link format, fence and budget', () => {
    const html = render(view());
    expect(html).toContain('<code>quest/7bc433b0</code>');
    expect(html).toContain(`Quest: https://tanduna.test/projects/motion-foundry/quests/${TASK}`);
    expect(html).toContain('<code>src/export/**</code>');
    expect(html).not.toContain('<code>**</code>');
    expect(html).toContain('<strong>600</strong> changed lines (size M)');
    expect(html).toContain('No pull request has named this quest yet.');
    expect(html).not.toContain('Size rule');
  });

  it('separates open drafts, reviewable work, merges and closed attempts without adding their line budgets', () => {
    const html = render(view({
      pulls: [
        pull({ number: 1, pullState: 'merged', changedLines: 90 }),
        pull({ number: 2, pullState: 'closed', changedLines: 80 }),
        pull({ number: 3, draft: true, authorLogin: null, changedLines: 70 }),
        pull({ number: 4, changedLines: 60, checks: [{ key: 'ci', status: 'pass', summary: 'CI passes.', details: [] }] }),
      ],
      activity: {
        total: 4, open: 2, drafts: 1, merged: 1, closed: 1, authors: 1, unknownAuthors: 1,
        openPassed: 2, reviewable: 1, oldestPass: Date.now() - 3 * 60 * 60_000, ciPassed: 1, openBounced: 0, mergedReference: null,
      },
    }));
    expect(html).toContain('4 linked pull requests');
    expect(html).toContain('2 open');
    expect(html).toContain('1 draft');
    expect(html).toContain('1 merged');
    expect(html).toContain('1 closed without merge');
    expect(html).toContain('1 GitHub author');
    expect(html).toContain('Author unavailable for 1 PR');
    expect(html).toContain('1 awaiting review');
    expect(html).toContain('3 hours');
    expect(html).not.toContain('awaiting review</b> · waiting');
    expect(html).toContain('90 / 600 lines at check');
    expect(html).toContain('2 open PRs passed the Gauntlet');
    expect(html).toContain('Closed without merge');
    expect(html).toContain('Draft');
    expect(html).toContain('Author unavailable');
    expect(html).toContain('CI passed');
    expect(html).toContain('1 PR with a reported CI pass');
    expect(html).toContain('CI not reported');
    expect(html).toContain('Proof commands unverified');
    expect(html).toContain('Model and token usage not reported');
    expect(html).not.toContain('300 lines');
    expect(html).not.toContain('Tested');
  });

  const passes: GauntletPullView['checks'] = (['link', 'claim', 'fence', 'size', 'ci'] as const)
    .map((key) => ({ key, status: 'pass', summary: 'Internal check prose', details: [] }));

  it('shows the exact PR head and all five results without implying review or proof', () => {
    const html = render(view({ pulls: [pull({ checks: passes })] }));
    expect(html).toContain('Check details');
    expect(html).toContain('for PR #7');
    expect(html).toContain('a'.repeat(40));
    expect(html).toContain('data-coverage="complete"');
    for (const key of ['Link', 'Claim', 'Fence', 'Size', 'CI']) {
      expect(html).toContain(`<dt>${key}</dt><dd>Passed</dd>`);
    }
    expect(html).not.toContain('Internal check prose');
    expect(html).toContain('Check proof commands, model and independent reviews on GitHub.');
    expect(html).not.toContain('Approved');
  });

  it('calls out passing drafts and a missing CI result without upgrading either', () => {
    const html = render(view({
      activity: { ...view().activity, total: 1, open: 1, drafts: 1, openPassed: 1 },
      pulls: [pull({ draft: true, checks: passes.map((check) => check.key === 'ci' ? { ...check, status: 'skip' } : check) })],
    }));
    expect(html).toContain('Only drafts passed. No PR is ready for review.');
    expect(html).toContain('data-coverage="partial"');
    expect(html).toContain('<dt>CI</dt><dd>Not reported</dd>');
    expect(html).not.toContain('CI passed');
    expect(html).not.toContain('awaiting review');
  });

  it('keeps warnings, pending CI and a failed fence visible alongside the outcomes', () => {
    const html = render(view({
      pulls: [pull({ status: 'BOUNCED', checks: [
        { key: 'link', status: 'pass', summary: 'Linked', details: [] },
        { key: 'claim', status: 'skip', summary: 'Skipped', details: [] },
        { key: 'fence', status: 'fail', summary: 'Path outside fence', details: ['changes.txt'] },
        { key: 'size', status: 'warn', summary: 'Over budget', details: ['One atomic change'] },
        { key: 'ci', status: 'pending', summary: 'Waiting on CI', details: [] },
      ] })],
    }));
    for (const detail of ['<dt>Fence</dt><dd>Failed</dd>', '<dt>Claim</dt><dd>Skipped</dd>',
      '<dt>Size</dt><dd>Warning</dd>', '<dt>CI</dt><dd>Pending</dd>', 'changes.txt', 'One atomic change']) {
      expect(html).toContain(detail);
    }
  });

  it('labels missing details on a pass and keeps an unjudged head free of old results', () => {
    const partial = render(view({ pulls: [pull({ authorLogin: null, changedLines: null, checks: [] })] }));
    expect(partial).toContain('>Passed<');
    expect(partial).toContain('Partial details');
    expect(partial).toContain('Size unavailable');
    expect(partial.match(/<dd>Unavailable<\/dd>/g)).toHaveLength(5);
    const stale = render(view({ pulls: [pull({ status: null, headSha: 'b'.repeat(40), checks: passes })] }));
    expect(stale).toContain('No result for this head');
    expect(stale).toContain('b'.repeat(40));
    expect(stale).not.toMatch(/>Passed<|CI passed|lines at check|On GitHub/);
  });

  it('explains when the detailed list is shorter than the totals', () => {
    const html = render(view({
      activity: {
        total: 55, open: 0, drafts: 0, merged: 55, closed: 0, authors: 1, unknownAuthors: 0,
        openPassed: 0, reviewable: 0, oldestPass: null, ciPassed: 0, openBounced: 0, mergedReference: null,
      },
      pulls: Array.from({ length: 50 }, (_, i) => pull({ number: i + 1, pullState: 'merged' })),
    }));
    expect(html).toContain('55 linked pull requests');
    expect(html).toContain('Showing 50 of 55');
    expect(html).not.toContain('awaiting review');
  });

  it('stamps verdicts and only says "On GitHub" once GitHub confirmed the check run', () => {
    const html = render(
      view({
        pulls: [
          pull(),
          pull({
            number: 8,
            status: 'BOUNCED',
            publishState: 'FAILED',
            checks: [{ key: 'fence', status: 'fail', summary: '1 path is outside the quest fence.', details: ['package.json'] }],
          }),
          pull({ number: 9, status: null, publishState: 'NONE', htmlUrl: '', title: '' }),
        ],
      }),
    );
    expect(html).toContain('>Passed<');
    expect(html).toContain('>Bounced<');
    expect(html).toContain('>Not judged yet<');
    expect(html.match(/On GitHub</g)).toHaveLength(1);
    expect(html).toContain('Not on GitHub yet: retrying');
    expect(html).toContain('Reading from GitHub');
    expect(html).toContain('<code>package.json</code>');
    expect(html).toContain('href="https://github.com/octo/project/pull/7"');
    expect(html).not.toContain('href=""');
  });

  it('shows the size form to maintainers only, with the saved rule selected', () => {
    expect(render(view({ canManage: true }), null, false)).not.toContain('Size rule');
    const html = render(view({ canManage: true, isDefault: false, settings: { sizeClass: 'S', maxChangedLines: 120, budgetReason: null }, budget: 120 }));
    expect(html).toContain('Size rule');
    expect(html).toMatch(/checked="" value="S"/);
    expect(html).toContain('value="120"');
    expect(html).toContain('Reset to M');
    expect(html).toContain('(set by a maintainer)');
  });

  it('names a budget raised above its size with the reason, and quotes an over-budget justification as text', () => {
    const html = render(
      view({
        isDefault: false,
        settings: { sizeClass: 'S', maxChangedLines: 900, budgetReason: 'Migration plus UI' },
        budget: 900,
        pulls: [
          pull({
            status: 'PASSED',
            checks: [
              { key: 'size', status: 'warn', summary: '950 changed lines; the budget is 900. Size justification: present.', details: ['<b>Parser</b> and fixtures change together.'] },
            ],
          }),
        ],
      }),
    );
    expect(html).toContain('(raised above size S: Migration plus UI)');
    expect(html).toContain('Size justification: present.');
    expect(html).toContain('&lt;b&gt;Parser&lt;/b&gt; and fixtures change together.');
    expect(html).not.toContain('<code>&lt;b&gt;');
  });

  it('maps only known notices', () => {
    expect(gauntletNotice('saved')?.tone).toBe('ok');
    expect(gauntletNotice(['invalid'])?.tone).toBe('error');
    expect(gauntletNotice('<script>')).toBeNull();
    expect(render(view(), gauntletNotice('forbidden'))).toContain('role="alert"');
  });
});

it('does not let saving the size rule compete with the claim for attention', () => {
  const save = render(view({ canManage: true })).match(/<button[^>]*value="save"[^>]*>/)?.[0];
  expect(save).toContain('class="td-btn"');
});
