import { afterAll, beforeAll, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/*
 * Proposals orientation slice, outside the detail route: the pure presentation
 * helper, the Proposals navigation glyph, the list's one orientation sentence,
 * and the direct X contact link in the shared site footer.
 */

const state = vi.hoisted(() => ({
  viewer: null as null | { id: string; displayName: string; username: string },
  proposals: [] as unknown[],
  canCreate: false,
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  usePathname: () => '/p/demo/proposals',
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('../lib/actor', () => ({
  currentActor: async () => state.viewer,
  requireActor: async () => {
    if (!state.viewer) throw new Error('redirect /auth/sign-in');
    return state.viewer;
  },
}));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => ({
    listProjectProposals: async () => ({ project: PROJECT, proposals: state.proposals }),
    capabilitiesFor: async () => new Set(state.canCreate ? ['proposal.create'] : []),
  }),
  saveApp: async () => undefined,
}));

import {
  LONG_BODY_CHARS,
  PROPOSAL_LIST_ORIENTATION,
  hasLongProposalContent,
  proposalAnchors,
  proposalNextStep,
  publicationBoxText,
} from '../lib/proposal-presentation';
import { projectGroups, projectSections } from '../components/tanduna/ProjectNav';
import { Group } from '../components/tanduna/LocationBar';
import { Icon } from '../components/tanduna/Icon';
import { SiteFooter } from '../components/tanduna/Frame';
import ProposalsPage from '../app/p/[projectSlug]/proposals/page';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const PROJECT = { id: 'proj-1', slug: 'demo', name: 'Demo project', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' };
const EQUAL_POLICY = {
  roleWeights: {},
  roleWeightCap: 0,
  tenureUnitDays: 1,
  tenureWeightPerUnit: 0,
  tenureWeightCap: 0,
  contributionWeightPerUnit: 0,
  contributionWeightCap: 0,
  totalWeightCap: 1,
};

function proposal(status: string, title: string) {
  return {
    id: `prop-${title.toLowerCase().replaceAll(' ', '-')}`,
    authorUserId: 'u-author',
    title,
    body: `First line about ${title}.`,
    status,
    revision: 1,
    approvedOptionKey: null,
    pollMode: 'WEIGHTED',
    pollPolicy: EQUAL_POLICY,
    advisory: null,
    voteOpenedAt: status === 'VOTING' ? 1_750_000_000_000 : null,
    voteSnapshot: [],
  };
}

async function renderList(view?: string): Promise<string> {
  const element = await ProposalsPage({
    params: Promise.resolve({ projectSlug: 'demo' }),
    searchParams: Promise.resolve(view ? { view } : {}),
  });
  return renderToStaticMarkup(element);
}

/* Pure helper --------------------------------------------------------------- */

test('published next step derives only from an actual PUBLISHED publication', () => {
  const published = proposalNextStep({ status: 'DECIDED_APPROVED', publicationStatus: 'PUBLISHED', slug: 'demo' });
  assert.deepEqual(published, {
    kind: 'published',
    text: 'Read the published quests.',
    href: '/projects/demo/roadmap',
    label: 'Roadmap',
  });
  // Approval alone keeps the ordinary conversion wording and no roadmap destination.
  assert.deepEqual(proposalNextStep({ status: 'DECIDED_APPROVED', publicationStatus: null, slug: 'demo' }), {
    kind: 'text',
    text: 'A maintainer turns it into a quest.',
  });
  // A frozen plan that is not published keeps its actual state instead of the published wording.
  for (const status of ['SUBMITTED', 'REVIEWED', 'REJECTED'] as const) {
    const step = proposalNextStep({ status: 'DECIDED_APPROVED', publicationStatus: status, slug: 'demo' });
    assert.equal(step.kind, 'text');
    assert.equal(step.text, `The linked quest plan is ${status.toLowerCase()}; its quests are not published.`);
    assert.ok(!step.text.includes('Read the published'), `${status} must not read as published`);
  }
  // A publication never turns another status into a published claim.
  for (const status of ['DISCUSSION', 'VOTING', 'DECIDED_REJECTED', 'DEFERRED', 'IMPLEMENTING']) {
    assert.equal(proposalNextStep({ status, publicationStatus: 'PUBLISHED', slug: 'demo' }).kind, 'text');
  }
});

test('other statuses keep their existing next-step lines', () => {
  const expected: Record<string, string> = {
    DRAFT: 'The author opens it for discussion.',
    DISCUSSION: 'A maintainer opens voting.',
    VOTING: 'A maintainer records the decision.',
    DECIDED_REJECTED: 'Nothing further.',
    DEFERRED: 'A maintainer resumes or closes it.',
    IMPLEMENTING: 'Review on GitHub.',
    DELIVERED: 'Nothing further.',
    SUPERSEDED: 'Follow the replacing proposal.',
    CANCELLED: 'Nothing further.',
  };
  for (const [status, text] of Object.entries(expected)) {
    assert.deepEqual(proposalNextStep({ status, publicationStatus: null, slug: 'demo' }), { kind: 'text', text });
  }
  assert.deepEqual(proposalNextStep({ status: 'UNKNOWN_STATE', publicationStatus: null, slug: 'demo' }), { kind: 'text', text: 'Nothing further.' });
});

test('publication box text is prospective before publication and factual after', () => {
  const before = publicationBoxText({ optionLabel: 'Yes', optionKey: 'yes', publicationStatus: 'REVIEWED' });
  assert.equal(before, 'This frozen quest set implements Yes (yes). A recorded passing review is required before voting. Approval of this exact option publishes the quests.');
  const after = publicationBoxText({ optionLabel: 'Yes', optionKey: 'yes', publicationStatus: 'PUBLISHED' });
  assert.equal(after, 'This frozen quest set implements Yes (yes). Its quests are published.');
  assert.ok(!after.includes('publishes the quests'), 'published wording must not describe publication as future');
});

test('anchors appear only for long content, one word each, to the existing section ids', () => {
  assert.deepEqual(proposalAnchors({ phase: 'closed', long: false }), []);
  assert.deepEqual(proposalAnchors({ phase: 'closed', long: true }), [
    { href: '#poll-title', label: 'Options' },
    { href: '#discuss-title', label: 'Discuss' },
  ]);
  assert.deepEqual(proposalAnchors({ phase: 'open', long: true })[0], { href: '#poll-title', label: 'Ballot' });
  assert.ok(proposalAnchors({ phase: 'before', long: true }).every((anchor) => !anchor.label.includes(' ')), 'labels are one word');
  assert.equal(hasLongProposalContent({ body: 'short', hasPublication: false }), false);
  assert.equal(hasLongProposalContent({ body: 'short', hasPublication: true }), true);
  assert.equal(hasLongProposalContent({ body: 'x'.repeat(LONG_BODY_CHARS), hasPublication: false }), false);
  assert.equal(hasLongProposalContent({ body: 'x'.repeat(LONG_BODY_CHARS + 1), hasPublication: false }), true);
});

/* Shared Group anchor target ------------------------------------------------- */

test('Group keeps its default heading; anchorTarget adds only native focus and header clearance', () => {
  const plain = renderToStaticMarkup(createElement(Group, { id: 'g-plain', title: 'Plain', count: 2, children: createElement('p', null, 'rows') }));
  assert.ok(plain.includes('<h2 id="g-plain">Plain</h2>'), 'default heading has no tabindex or class');
  assert.ok(plain.startsWith('<section class="td-group" aria-labelledby="g-plain">'), 'default section unchanged');
  assert.ok(!plain.includes('tabindex') && !plain.includes('scroll-mt'), 'default group untouched');

  const target = renderToStaticMarkup(createElement(Group, { id: 'g-target', title: 'Target', anchorTarget: true, flush: true, children: createElement('p', null, 'rows') }));
  // Two sticky bars below md (mobile bar plus section strip, 115px) need 9rem; the single desktop header needs 5rem.
  assert.ok(target.includes('<h2 id="g-target" tabindex="-1" class="scroll-mt-36 md:scroll-mt-20">Target</h2>'), 'anchor target takes programmatic focus and clears both sticky stacks');
  assert.ok(target.startsWith('<section class="td-group !mt-0" aria-labelledby="g-target">'), 'section and labelling unchanged');
  assert.ok(!target.includes('onclick') && !target.includes('onfocus') && !target.includes('<script'), 'native behaviour only');
});

/* Navigation glyph ----------------------------------------------------------- */

test('Proposals navigation uses the existing compose glyph with the same label and route', () => {
  assert.deepEqual(projectGroups('demo').map(group => group.label), [null, 'Project']);
  assert.deepEqual(projectGroups('demo')[0]!.items.map(item => item.label), ['Overview', 'Proposals', 'Quests']);
  assert.deepEqual(projectGroups('demo')[1]!.items.map(item => item.label), ['Needs', 'Members', 'Pulls', 'Releases']);
  const icons = Object.fromEntries(projectSections('demo').map((item) => [item.label, item.icon]));
  assert.deepEqual(icons, { Overview: 'circle-dot', Proposals: 'compose', Quests: 'check', Needs: 'sparkle', Members: 'users', Pulls: 'pull', Releases: 'tag' });
  const glyph = renderToStaticMarkup(createElement(Icon, { name: 'compose' }));
  assert.ok(glyph.includes('<svg'), 'compose glyph renders');
  assert.ok(glyph.includes('aria-hidden="true"'), 'glyph stays decorative; the visible label names the link');
});

/* Footer contact ------------------------------------------------------------- */

test('site footer carries one direct X link with a one-word label and a clear accessible name', () => {
  for (const viewer of [null, { displayName: 'Ada', username: 'ada' }]) {
    const html = renderToStaticMarkup(createElement(SiteFooter, { viewer }));
    assert.ok(html.includes('href="https://x.com/CrazyUtopian"'), 'X profile link present');
    assert.ok(/<a href="https:\/\/x\.com\/CrazyUtopian"[^>]*aria-label="Tanduna on X"[^>]*>X<\/a>/.test(html), 'visible label is X and the accessible name says what it is');
    assert.ok(html.includes('rel="me noopener noreferrer"'), 'external link relationship set');
    assert.equal(html.split('x.com/CrazyUtopian').length - 1, 1, 'exactly one X link');
    assert.ok(!html.includes('mailto:'), 'no email link: receiving is not configured');
    assert.ok(!/feedback/i.test(html), 'no feedback form: its backend contract is pending');
    assert.ok(!html.includes('<form'), 'footer has no form');
  }
});

/* List orientation ----------------------------------------------------------- */

test('groups current stages before reachable history without changing settled/all meaning', async () => {
  state.viewer = null;
  state.proposals = [proposal('DISCUSSION', 'Discuss first'), proposal('VOTING', 'Vote now'), proposal('DRAFT', 'Unsent'), proposal('DECIDED_APPROVED', 'Old decision'), proposal('DEFERRED', 'Later'), proposal('CANCELLED', 'Cancelled work')];
  const html = await renderList();
  assert.ok(!html.includes(PROPOSAL_LIST_ORIENTATION), 'removed orientation wall stays removed');
  assert.ok(html.indexOf('id="voting-title"') < html.indexOf('id="discussion-title"'));
  assert.ok(html.indexOf('id="discussion-title"') < html.indexOf('id="drafts-title"'));
  assert.ok(html.includes('First line about Vote now.') && html.includes('>Voting<'), 'title/body access and actual status survive');
  assert.ok(html.includes('Unsent') && html.includes('>Draft<'), 'unsent content remains truthful');
  assert.ok(html.includes('Old decision') && html.includes('<summary>History'), 'history remains reachable');
  assert.ok(!/<details[^>]* open/.test(html), 'history starts closed with current work');
  assert.ok(!html.includes('/proposals/new'), 'anonymous cannot create');
  const settled = await renderList('settled');
  for (const title of ['Old decision', 'Later', 'Cancelled work']) assert.ok(settled.includes(title));
  for (const title of ['Discuss first', 'Vote now', 'Unsent']) assert.ok(!settled.includes(title), 'settled excludes current stages');
  assert.ok(/<details[^>]* open/.test(settled), 'settled history is open');
  assert.ok(settled.includes('href="/p/demo/proposals?view=all"'), 'All recovers the complete set');
  const all = await renderList('all');
  for (const title of ['Discuss first', 'Vote now', 'Unsent', 'Old decision', 'Later', 'Cancelled work']) assert.ok(all.includes(title));
  assert.ok(/<details[^>]* open/.test(all), 'all expands history');
});

test('empty project keeps one concise state and no anonymous creation control', async () => {
  state.viewer = null; state.proposals = [];
  const html = await renderList();
  assert.ok(!html.includes(PROPOSAL_LIST_ORIENTATION));
  assert.ok(html.includes('No proposals yet.'));
  assert.ok(!html.includes('/proposals/new'));
});

test('New is available exactly once only with proposal.create', async () => {
  state.viewer = { id: 'u-member', displayName: 'Mel', username: 'mel' }; state.proposals = [];
  try {
    state.canCreate = false;
    assert.ok(!(await renderList()).includes('/proposals/new'), 'signed in alone is insufficient');
    state.canCreate = true;
    const html = await renderList();
    assert.equal(html.split('href="/p/demo/proposals/new"').length - 1, 1, 'one creation entry');
    assert.ok(!html.includes(PROPOSAL_LIST_ORIENTATION));
  } finally { state.viewer = null; state.canCreate = false; }
});


test('a settled filter with no historical rows does not show current proposals and offers All', async () => {
  state.viewer = null; state.proposals = [proposal('VOTING', 'Open only')];
  const html = await renderList('settled');
  assert.ok(!html.includes('Open only'), 'current proposal is not a historical result');
  assert.ok(!html.includes('Nothing open.'), 'empty result is about history, not current work');
  assert.ok(html.includes('href="/p/demo/proposals?view=all"'), 'filtered empty state can recover');
});
