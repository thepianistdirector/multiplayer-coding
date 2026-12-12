import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Project } from '@multiplayer/server';
import { PublicQuestClaim } from '../components/tanduna/PublicQuestClaim';
import { PublicTaskBrief, type SavedTask } from '../components/tanduna/PublicTaskBrief';
import { QuestGauntlet } from '../components/tanduna/QuestGauntlet';
import { questStamp } from '../lib/quest-stamp';

const fields = { title: 'Advance colony flora', goal: 'Plants advance one step per tick.', body: 'Add a tick().', acceptanceCriteria: ['Unit tests pass.'], repositoryId: 'repo-saved', baseSha: 'base-commit-sha', allowedPaths: ['src/flora/**'], prohibitedPaths: ['secrets/**'], requiredCommands: ['pnpm test'], networkPolicy: 'none' as const, secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };
const project = { id: 'project-1', name: 'Neon Colony', slug: 'neon-colony', license: null } as unknown as Project;
const open = { id: 'tsk_9dca4317c04a2c71dc7e754ce9f5e414', title: fields.title, revision: 1, status: 'READY', fields, modelRequirement: null, claim: null, supersession: null } as unknown as SavedTask;

const render = (props: Partial<Parameters<typeof PublicTaskBrief>[0]> = {}) =>
  renderToStaticMarkup(createElement(PublicTaskBrief, {
    project, task: open, claim: createElement('p', { id: 'claim-slot' }, 'Claim slot'),
    size: { sizeClass: 'M', budget: 600 }, pulls: [], ...props,
  }));

/** The page without the folded "Quest details", which is where reference data lives. */
const unfolded = (html: string) => html.replace(/<details[^>]*data-quest-details[\s\S]*?<\/details><\/div><\/main>/, '</div></main>');

const publication = (state: 'DRAFT' | 'SUBMITTED' | 'PUBLISHED' | 'LEGACY_UNREVIEWED', dependsOnTaskIds: string[] = []) =>
  ({ state, publicationId: null, reviewStatus: null, reviewEvidenceKind: null, snapshotHash: null, roadmapPosition: null, dependsOnTaskIds });

describe('the quest page reads as a ticket', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('puts the stamp and the claim above everything there is to read', () => {
    const html = render();
    const claim = html.indexOf('Claim slot');
    expect(claim).toBeGreaterThan(html.indexOf('<h1'));
    expect(claim).toBeLessThan(html.indexOf('Done when'));
    expect(html).toContain('data-stamp="open">Open<');
    expect(html).toContain('Copy for my agent');
  });

  it('puts the claim before the objective, so a long one cannot push it off a phone screen', () => {
    const html = render();
    expect(html.indexOf('Claim slot')).toBeLessThan(html.indexOf(fields.goal));
    expect(html.indexOf('Claim slot')).toBeLessThan(html.indexOf('Change only'));
  });

  it('draws a box to tick next to each criterion only while there is work left', () => {
    expect(render()).toContain('data-boxes="true"');
    expect(render()).toMatch(/<label[^>]*><input[^>]*type="checkbox"[^>]*\/><span>Unit tests pass\.<\/span><\/label>/);
    expect(render()).toContain('Checks stay on this page');
    expect(render({ claimKind: 'waiting' })).not.toContain('type="checkbox"');
    for (const status of ['DONE', 'CANCELLED']) {
      const html = render({ task: { ...open, status } as SavedTask });
      expect(html).toContain('Unit tests pass.');
      expect(html).toContain('data-boxes="false"');
      expect(html).not.toContain('type="checkbox"');
    }
  });

  it('states the three terms of the work in plain words', () => {
    const html = render();
    for (const term of ['Change only', 'src/flora/**', 'Must pass', 'pnpm test', 'Size', 'M, up to 600 lines']) expect(html).toContain(term);
  });

  it('keeps ids and unset values out of sight until the details are opened', () => {
    const html = render();
    for (const reference of ['repo-saved', 'base-commit-sha', 'secrets/**', open.id]) expect(html).toContain(reference);
    const seen = unfolded(html);
    expect(seen).not.toContain('repo-saved');
    expect(seen).not.toContain('base-commit-sha');
    expect(seen).not.toContain('Not configured');
    // The branch carries a short form of the id, which a contributor does need.
    expect(seen).toContain('quest/9dca4317');
  });

  it('says plainly when there is nothing to run or no fence', () => {
    const html = render({ task: { ...open, fields: { ...fields, allowedPaths: ['**'], requiredCommands: [] } } as SavedTask });
    expect(html).toContain('Any file');
    expect(html).toContain('A manual check');
  });

  it('calls the fence "Any file" when one rule covers the repository, and still names what is off limits', () => {
    const seen = unfolded(render({ task: { ...open, fields: { ...fields, allowedPaths: ['**', 'src/flora/**'] } } as SavedTask }));
    expect(seen).toContain('Any file');
    expect(seen).toContain('Never touch');
    expect(seen).toContain('secrets/**');
  });

  it('keeps standalone claims usable without promising a check on an unknown repository', () => {
    const help = unfolded(render({ claimKind: 'claim', repository: null }));
    expect(help).toContain('href="/projects/neon-colony/members"');
    expect(help).toContain('Copy for my agent');
    expect(help).not.toContain('The Gauntlet checks it');
    expect(help).not.toContain('as long as your pull request is open');
  });

  it('names the repository the pull request goes to', () => {
    const html = render({ repository: { fullName: 'acme/neon-colony', htmlUrl: 'https://github.com/acme/neon-colony' } });
    expect(unfolded(html)).toContain('href="https://github.com/acme/neon-colony"');
  });

  it('keeps review bookkeeping in the details unless something has to be done first', () => {
    expect(render({ publication: publication('LEGACY_UNREVIEWED') })).toContain('Unreviewed');
    expect(unfolded(render({ publication: publication('LEGACY_UNREVIEWED') }))).not.toContain('Unreviewed');
    expect(unfolded(render({ publication: publication('LEGACY_UNREVIEWED', ['tsk_first']) }))).toContain('Prerequisites');
  });

  it('does not stamp a quest Open while the one before it is unfinished', () => {
    const waitingOn = (status: string) => render({ publication: publication('PUBLISHED', ['tsk_first']), prerequisites: [{ taskId: 'tsk_first', title: 'Plant the seeds', status, read: 'available' }] });
    expect(waitingOn('READY')).toContain('data-stamp="draft">Waiting<');
    expect(waitingOn('READY')).not.toContain('<b>Claim it.</b>');
    expect(waitingOn('READY')).not.toContain('Copy for my agent');
    expect(unfolded(waitingOn('READY'))).toContain('read the brief');
    expect(waitingOn('READY')).toContain('href="/quests?open=1"');
    expect(waitingOn('READY')).toContain('Plant the seeds');
    expect(waitingOn('DONE')).toContain('data-stamp="open">Open<');
    expect(waitingOn('DONE')).toContain('<b>Claim it.</b>');
  });

  it('does not claim a quest is waiting when the one before it could not be read', () => {
    const html = render({ publication: publication('PUBLISHED', ['tsk_first']), prerequisites: [{ taskId: 'tsk_first', title: null, status: null, read: 'failed' }] });
    expect(html).toContain('data-stamp="draft">Unconfirmed<');
    expect(html).not.toContain('<b>Claim it.</b>');
  });

  it.each(['no-role', 'unavailable'] as const)('does not tell a reader to claim when the claim box reports %s', (claimKind) => {
    const html = render({ claimKind });
    expect(html).not.toContain('<b>Claim it.</b>');
    expect(html).not.toContain('Copy the brief into your coding agent');
    expect(html).not.toContain('Copy for my agent');
    expect(html).toContain('Download Markdown brief');
  });

  it('keeps the saved network and permission limits in the details', () => {
    const limited = { ...open, fields: { ...fields, networkPolicy: 'restricted', maxExecutionPermissions: ['read-files', 'run-tests'] } } as unknown as SavedTask;
    const html = render({ task: limited });
    expect(html).toContain('Network');
    expect(html).toContain('Restricted');
    expect(html).toContain('read-files, run-tests');
    expect(unfolded(html)).not.toContain('read-files');
    expect(render()).not.toContain('Permissions');
  });

  it('keeps prerequisites at the same heading level as the brief when the claim action is gone', () => {
    const html = render({
      task: { ...open, status: 'DONE', completion: { pullNumber: 12 } } as unknown as SavedTask,
      claim: null,
      publication: publication('PUBLISHED', ['tsk_first']),
      prerequisites: [{ taskId: 'tsk_first', title: 'Plant the seeds', status: 'DONE', read: 'available' }],
    });
    expect(html).toMatch(/<h2[^>]*>Prerequisites<\/h2>/);
    expect(html).toContain('href="/projects/neon-colony/quests/tsk_first"');
  });

  it('names a prerequisite the reader cannot see without printing its id up front', () => {
    const html = render({ publication: publication('PUBLISHED', ['tsk_secret0000']), prerequisites: [{ taskId: 'tsk_secret0000', title: null, status: null, read: 'unavailable' }] });
    expect(unfolded(html)).toContain('Unavailable prerequisite');
    expect(unfolded(html)).not.toContain('tsk_secret0000');
    expect(html).toContain('tsk_secret0000');
  });

  it('keeps the saved work status readable when a verdict takes the stamp', () => {
    const html = render({ task: { ...open, status: 'BLOCKED' } as SavedTask, pulls: [{ number: 3, draft: false, pullState: 'open', status: 'PASSED' }] });
    expect(html).toContain('data-stamp="passed">Passed<');
    expect(html).toContain('Gauntlet only. Review happens on GitHub.');
    expect(html).toContain('<dt>Status</dt><dd>Blocked</dd>');
  });

  it('gives a signed-out visitor a button, not a sentence with a link in it', () => {
    const html = renderToStaticMarkup(createElement(PublicQuestClaim, { state: { kind: 'sign-in', repositoryMatched: true, href: '/auth/sign-in?next=q' }, slug: 'neon-colony', taskId: open.id, action: vi.fn(), releaseAction: vi.fn() }));
    expect(html).toMatch(/<a [^>]*class="td-btn td-btn-primary td-btn-lg"[^>]*>Sign in to claim it<\/a>/);
  });

  it('folds the five checks, whose rules spell out the quest id', () => {
    const view = { activity: { total: 0 }, pulls: [], settings: { sizeClass: 'M', maxChangedLines: null, budgetReason: null }, budget: 600, canManage: false, isDefault: true } as unknown as Parameters<typeof QuestGauntlet>[0]['view'];
    const html = renderToStaticMarkup(createElement(QuestGauntlet, { view, projectSlug: 'neon-colony', taskId: open.id, questUrl: `https://tanduna.com/projects/neon-colony/quests/${open.id}`, allowedPaths: [], notice: null }));
    expect(html.replace(/<details[\s\S]*?<\/details>/g, '')).not.toContain(open.id);
    expect(html).toContain('<summary>The five checks</summary>');
  });

  it('states the same fence in the five checks as on the ticket', () => {
    const view = { activity: { total: 0 }, pulls: [], settings: { sizeClass: 'M', maxChangedLines: null, budgetReason: null }, budget: 600, canManage: false, isDefault: true } as unknown as Parameters<typeof QuestGauntlet>[0]['view'];
    const html = renderToStaticMarkup(createElement(QuestGauntlet, { view, projectSlug: 'neon-colony', taskId: open.id, questUrl: 'https://tanduna.com/q', allowedPaths: ['**', 'src/flora/**'], notice: null }));
    expect(html).toContain('Any path in the repository, except excluded paths.');
  });

  it('does not make handing over a draft the main action', () => {
    expect(render({ publication: publication('DRAFT'), claim: null })).toMatch(/<button[^>]*class="td-btn td-btn-lg "[^>]*>Copy for my agent</);
  });

  it('makes the hand-off the main action only for whoever holds the quest', () => {
    const taken = { ...open, status: 'CLAIMED', claim: { userId: 'user-ana', displayName: 'Ana', claimedAt: 0, note: null } } as unknown as SavedTask;
    const handOff = (html: string) => html.match(/<button[^>]*class="([^"]*)"[^>]*>Copy for my agent</)?.[1];
    expect(handOff(render({ task: taken, holding: true }))).toContain('td-btn-primary');
    expect(render({ task: taken })).not.toContain('Copy for my agent');
  });

  it('stops telling whoever holds the quest to claim it', () => {
    const taken = { ...open, status: 'CLAIMED', claim: { userId: 'user-ana', displayName: 'Ana', claimedAt: 0, note: null } } as unknown as SavedTask;
    const mine = render({ task: taken, holding: true });
    expect(mine).toContain('<b>You claimed it.</b>');
    expect(mine).not.toContain('<b>Claim it.</b>');
    const someoneElse = render({ task: taken });
    expect(someoneElse).not.toContain('<b>Claim it.</b>');
    expect(someoneElse).toContain('href="/quests?open=1"');
    expect(render()).toContain('<b>Claim it.</b>');
  });

  it('links straight to the evidence and keeps the overall verdict beyond the detail limit', () => {
    const html = render({
      task: { ...open, status: 'CLAIMED' } as SavedTask, gauntlet: createElement('h2', { id: 'gauntlet-title' }, 'The Gauntlet'),
      activity: {
        total: 54, open: 51, drafts: 50, merged: 1, closed: 2, authors: 1, unknownAuthors: 0,
        openPassed: 51, reviewable: 1, oldestPass: 1, ciPassed: 2, openBounced: 0, mergedReference: null,
      },
      pulls: Array.from({ length: 50 }, (_, i) => ({ number: i + 1, pullState: 'open', draft: true, status: 'PASSED' })),
    });
    expect(html).toContain('data-stamp="passed">Passed<');
    expect(html).toContain('href="#gauntlet-title"');
    expect(html).toContain('54 linked pull requests');
    expect(html.indexOf('54 linked pull requests')).toBeLessThan(html.indexOf('Done when'));
    expect(render()).not.toContain('href="#gauntlet-title"');
  });

  it('uses the full set for a referenced merge or an older bounced head', () => {
    const activity = {
      total: 53, open: 52, drafts: 0, merged: 1, closed: 0, authors: 1, unknownAuthors: 0,
      openPassed: 0, reviewable: 0, oldestPass: null, ciPassed: 0, openBounced: 1, mergedReference: 1,
    };
    const pulls = Array.from({ length: 50 }, (_, i) => ({ number: i + 4, pullState: 'open' as const, draft: false, status: null }));
    const task = { ...open, status: 'DONE', completion: { pullNumber: 1 } } as unknown as SavedTask;
    expect(render({ task, activity, pulls })).toContain('Merged in pull request #1');
    expect(render({ task, activity: { ...activity, mergedReference: 5 }, pulls })).not.toContain('Merged in');
    expect(render({ task: open, activity: { ...activity, mergedReference: null }, pulls })).toContain('data-stamp="bounced">Bounced<');
  });

  it('lets the wave start on its own line without an orphan separator', () => {
    const wave = { id: 'b', name: 'Build the model', position: 2 };
    const html = render({ publication: { ...publication('PUBLISHED'), wave } });
    expect(html).toContain('>Build the model</span>');
    expect(html).not.toContain('· Build the model');
  });

  it('does not label a maintainer reference as a verified merge', () => {
    const html = render({
      task: { ...open, status: 'DONE', completion: { pullNumber: 12 } } as unknown as SavedTask,
      pulls: [{ number: 12, draft: false, pullState: 'closed', status: 'PASSED' }],
      claim: null, mergedHref: 'https://github.com/acme/neon-colony/pull/12',
    });
    expect(html).toContain('data-stamp="done">Done<');
    expect(html).toContain('Marked done with pull request #12');
    expect(html).not.toContain('Merged in');
  });

  it('keeps a passed draft distinct from a pull request ready for review', () => {
    const html = render({ task: { ...open, status: 'CLAIMED' } as SavedTask, pulls: [{ number: 1, pullState: 'open', draft: true, status: 'PASSED' }] });
    expect(html).toContain('>Draft PR<');
    expect(html).not.toContain('data-stamp="passed"');
  });

  const confirmed = {
    total: 1, open: 0, drafts: 0, merged: 1, closed: 0, authors: 1, unknownAuthors: 0,
    openPassed: 0, reviewable: 0, oldestPass: null, ciPassed: 0, openBounced: 0, mergedReference: 12,
  };
  it('links the pull request that merged it', () => {
    const html = render({ task: { ...open, status: 'DONE', completion: { pullNumber: 12 } } as unknown as SavedTask, activity: confirmed, pulls: [{ number: 12, draft: false, pullState: 'merged', status: 'PASSED' }], claim: null, mergedHref: 'https://github.com/acme/neon-colony/pull/12' });
    expect(html).toContain('<a href="https://github.com/acme/neon-colony/pull/12">Merged in pull request #12</a>');
  });

  it('drops the claim and the hand-off once the work is over', () => {
    const html = render({ task: { ...open, status: 'DONE', completion: { pullNumber: 12 } } as unknown as SavedTask, activity: confirmed, pulls: [{ number: 12, draft: false, pullState: 'merged', status: 'PASSED' }], claim: null });
    expect(html).toContain('data-stamp="merged">Merged<');
    expect(html).toContain('Merged in pull request #12');
    expect(html).not.toContain('Copy for my agent');
    expect(html).not.toContain('How to ship it');
  });
});

describe('the stamp says where a quest stands', () => {
  const passed = { pullState: 'open', status: 'PASSED' };
  const bounced = { pullState: 'open', status: 'BOUNCED' };

  it.each([
    ['open', { status: 'READY' }, null, [], 'Open'],
    ['open', { status: 'BACKLOG' }, null, [], 'Open'],
    ['claimed', { status: 'CLAIMED' }, null, [], 'Claimed'],
    ['passed', { status: 'CLAIMED' }, null, [bounced, passed], 'Passed'],
    ['bounced', { status: 'CLAIMED' }, null, [bounced], 'Bounced'],
    ['claimed', { status: 'CLAIMED' }, null, [{ pullState: 'closed', status: 'PASSED' }], 'Claimed'],
    ['merged', { status: 'DONE' }, null, [{ number: 4, pullState: 'merged' }], 'Merged'],
    ['done', { status: 'DONE', completion: { pullNumber: 4 } }, null, [{ number: 4, pullState: 'merged' }], 'Done'],
    ['done', { status: 'DONE', completion: { pullNumber: 4 } }, null, [], 'Done'],
    ['done', { status: 'DONE', completion: { pullNumber: 4 } }, null, [{ number: 5, pullState: 'merged' }], 'Done'],
    ['done', { status: 'DONE' }, null, [], 'Done'],
    ['closed', { status: 'CANCELLED' }, null, [], 'Closed'],
    ['closed', { status: 'BACKLOG', supersession: { kind: 'closed' } }, null, [], 'Closed'],
    ['closed', { status: 'BACKLOG', supersession: { reason: 'replaced' } }, null, [], 'Replaced'],
    ['draft', { status: 'BACKLOG' }, 'DRAFT', [], 'Draft'],
    ['draft', { status: 'BACKLOG' }, 'SUBMITTED', [], 'Awaiting review'],
    ['claimed', { status: 'IN_PROGRESS' }, null, [], 'In progress'],
    ['claimed', { status: 'IN_REVIEW' }, null, [], 'In review'],
    ['draft', { status: 'BLOCKED' }, null, [], 'Blocked'],
  ] as const)('%s: %o, publication %s', (tone, task, state, pulls, label) => {
    expect(questStamp(task as never, state ? publication(state) : null, pulls as never)).toEqual({ tone, label });
  });

  it.each([
    ['RUNNING', 'Review running'],
    ['CHANGES_REQUESTED', 'Changes requested'],
    ['FAILED', 'Review failed'],
    ['PASSED', 'Awaiting approval'],
    ['PENDING', 'Awaiting review'],
  ] as const)('a submitted quest whose review is %s says %s', (reviewStatus, label) => {
    const reviewed = { ...publication('SUBMITTED'), reviewStatus, reviewEvidenceKind: 'provider' as const, publicationId: 'pub_1', snapshotHash: 'hash' };
    expect(questStamp({ status: 'BACKLOG' } as never, reviewed, [])).toEqual({ tone: 'draft', label });
  });

  it('says a free quest is waiting when something has to be finished first', () => {
    expect(questStamp({ status: 'READY' } as never, null, [], 'waiting')).toEqual({ tone: 'draft', label: 'Waiting' });
    expect(questStamp({ status: 'READY' } as never, null, [], 'unknown')).toEqual({ tone: 'draft', label: 'Unconfirmed' });
    expect(questStamp({ status: 'CLAIMED' } as never, null, [], 'waiting')).toEqual({ tone: 'claimed', label: 'Claimed' });
  });
});
