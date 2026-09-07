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
    text: 'Read the published tasks.',
    href: '/projects/demo/roadmap',
    label: 'Roadmap',
  });
  // Approval alone keeps the ordinary conversion wording and no roadmap destination.
  assert.deepEqual(proposalNextStep({ status: 'DECIDED_APPROVED', publicationStatus: null, slug: 'demo' }), {
    kind: 'text',
    text: 'A maintainer turns it into a task.',
  });
  // A frozen plan that is not published keeps its actual state instead of the published wording.
  for (const status of ['SUBMITTED', 'REVIEWED', 'REJECTED'] as const) {
    const step = proposalNextStep({ status: 'DECIDED_APPROVED', publicationStatus: status, slug: 'demo' });
    assert.equal(step.kind, 'text');
    assert.equal(step.text, `The linked task plan is ${status.toLowerCase()}; its tasks are not published.`);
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
  assert.equal(before, 'This frozen task set implements Yes (yes). A recorded passing review is required before voting. Approval of this exact option publishes the tasks.');
  const after = publicationBoxText({ optionLabel: 'Yes', optionKey: 'yes', publicationStatus: 'PUBLISHED' });
  assert.equal(after, 'This frozen task set implements Yes (yes). Its tasks are published.');
  assert.ok(!after.includes('publishes the tasks'), 'published wording must not describe publication as future');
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
  const steer = projectGroups('demo').find((group) => group.label === 'Steer');
  assert.ok(steer, 'Steer group exists');
  assert.deepEqual(steer.items, [{ label: 'Proposals', href: '/p/demo/proposals', exact: false, icon: 'compose' }]);
  // The other sections keep their glyphs; the shared vote glyph is not redefined here.
  const icons = Object.fromEntries(projectSections('demo').map((item) => [item.label, item.icon]));
  assert.deepEqual(icons, {
    Overview: 'circle-dot',
    Proposals: 'compose',
    Tasks: 'check',
    Builds: 'bolt',
    Pulls: 'pull',
    Releases: 'tag',
    Members: 'users',
    Treasury: 'coins',
  });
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

test('populated list shows the one orientation sentence beside the existing title, filters and rows', async () => {
  state.viewer = null;
  state.proposals = [proposal('VOTING', 'Adopt the plan'), proposal('DECIDED_APPROVED', 'Old decision')];
  const html = await renderList();
  assert.ok(html.includes(PROPOSAL_LIST_ORIENTATION), 'orientation sentence present');
  assert.equal(html.split(PROPOSAL_LIST_ORIENTATION).length - 1, 1, 'sentence appears once');
  assert.ok(html.includes('class="td-sub"'), 'sentence renders as the title subtext');
  assert.ok(html.indexOf('>Proposals<') < html.indexOf(PROPOSAL_LIST_ORIENTATION), 'sentence follows the heading');
  assert.ok(html.indexOf(PROPOSAL_LIST_ORIENTATION) < html.indexOf('href="/p/demo/proposals/prop-adopt-the-plan"'), 'sentence precedes the rows');
  // Existing behaviour retained: Open filter, counts, phase line, weighting, and no anonymous creation control.
  assert.ok(html.includes('Adopt the plan') && !html.includes('Old decision'), 'default view lists open proposals only');
  assert.ok(html.includes('Decided and closed'), 'filters retained');
  assert.ok(html.includes('Equal weights'), 'weighting fact retained');
  assert.ok(!html.includes('New proposal'), 'anonymous visitor sees no creation control');
  assert.ok(!/\bvote now\b/i.test(html) && !html.includes('You can vote'), 'no promise that the visitor can vote');
  const settled = await renderList('settled');
  assert.ok(settled.includes(PROPOSAL_LIST_ORIENTATION) && settled.includes('Old decision'), 'sentence also on the settled view');
});

test('empty project keeps its existing empty state without the orientation sentence', async () => {
  state.viewer = null;
  state.proposals = [];
  const html = await renderList();
  assert.ok(!html.includes(PROPOSAL_LIST_ORIENTATION), 'no orientation sentence with nothing to open');
  assert.ok(html.includes('No proposals yet.'), 'existing empty state retained');
  assert.ok(html.includes('Join the project to propose and vote.'), 'existing anonymous instruction retained');
});

test('signed-in viewer keeps the existing New proposal entry and the sentence', async () => {
  state.viewer = { id: 'u-member', displayName: 'Mel', username: 'mel' };
  state.proposals = [proposal('DISCUSSION', 'Pick a licence')];
  const html = await renderList();
  assert.ok(html.includes(PROPOSAL_LIST_ORIENTATION));
  assert.ok(html.includes('href="/p/demo/proposals/new"'), 'existing creation entry retained for a signed-in viewer');
  state.viewer = null;
});
