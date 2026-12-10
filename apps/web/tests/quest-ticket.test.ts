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

  it('names the repository the pull request goes to', () => {
    const html = render({ repository: { fullName: 'acme/neon-colony', htmlUrl: 'https://github.com/acme/neon-colony' } });
    expect(unfolded(html)).toContain('href="https://github.com/acme/neon-colony"');
  });

  it('keeps review bookkeeping in the details unless something has to be done first', () => {
    const publication = { state: 'LEGACY_UNREVIEWED' as const, publicationId: null, reviewStatus: null, reviewEvidenceKind: null, snapshotHash: null, roadmapPosition: null, dependsOnTaskIds: [] as string[] };
    expect(render({ publication })).toContain('Unreviewed');
    expect(unfolded(render({ publication }))).not.toContain('Unreviewed');
    expect(unfolded(render({ publication: { ...publication, dependsOnTaskIds: ['tsk_first'] } }))).toContain('1 prerequisite');
  });

  it('gives a signed-out visitor a button, not a sentence with a link in it', () => {
    const html = renderToStaticMarkup(createElement(PublicQuestClaim, { state: { kind: 'sign-in', href: '/auth/sign-in?next=q' }, slug: 'neon-colony', taskId: open.id, action: vi.fn(), releaseAction: vi.fn() }));
    expect(html).toMatch(/<a [^>]*class="td-btn td-btn-primary td-btn-lg"[^>]*>Sign in to claim it<\/a>/);
  });

  it('folds the five checks, whose rules spell out the quest id', () => {
    const view = { pulls: [], settings: { sizeClass: 'M', maxChangedLines: null, budgetReason: null }, budget: 600, canManage: false, isDefault: true } as unknown as Parameters<typeof QuestGauntlet>[0]['view'];
    const html = renderToStaticMarkup(createElement(QuestGauntlet, { view, projectSlug: 'neon-colony', taskId: open.id, questUrl: `https://tanduna.com/projects/neon-colony/tasks/${open.id}`, allowedPaths: [], notice: null }));
    expect(html.replace(/<details[\s\S]*?<\/details>/g, '')).not.toContain(open.id);
    expect(html).toContain('<summary>The five checks</summary>');
  });

  it('does not make handing over a draft the main action', () => {
    const publication = { state: 'DRAFT' as const, publicationId: null, reviewStatus: null, reviewEvidenceKind: null, snapshotHash: null, roadmapPosition: null, dependsOnTaskIds: [] };
    expect(render({ publication, claim: null })).toMatch(/<button[^>]*class="td-btn td-btn-lg "[^>]*>Copy for my agent</);
  });

  it('drops the claim and the hand-off once the work is over', () => {
    const html = render({ task: { ...open, status: 'DONE', completion: { pullNumber: 12 } } as unknown as SavedTask, claim: null });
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
    ['merged', { status: 'DONE', completion: { pullNumber: 4 } }, null, [], 'Merged'],
    ['done', { status: 'DONE' }, null, [], 'Done'],
    ['closed', { status: 'CANCELLED' }, null, [], 'Closed'],
    ['closed', { status: 'BACKLOG', supersession: { kind: 'closed' } }, null, [], 'Closed'],
    ['closed', { status: 'BACKLOG', supersession: { reason: 'replaced' } }, null, [], 'Replaced'],
    ['draft', { status: 'BACKLOG' }, 'DRAFT', [], 'Draft'],
    ['draft', { status: 'BACKLOG' }, 'SUBMITTED', [], 'Awaiting review'],
  ] as const)('%s: %o, publication %s', (tone, task, publication, pulls, label) => {
    expect(questStamp(task as never, publication, pulls as never)).toEqual({ tone, label });
  });
});
