import { afterAll, beforeAll, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import React from 'react';
import type { ProposalDetailActions, ProposalDetailDisplay } from '../lib/proposal-detail-display';
import { renderToStaticMarkup } from 'react-dom/server';

/*
 * Proposal detail orientation: full authored body precedes the ballot; standing
 * sits at the ballot, maintainer actions and frozen plans follow; the Next line is true
 * for a PUBLISHED plan and unchanged for an ordinary approved poll; anonymous
 * viewers get no mutation control; every original fact and section survives.
 *
 * Synthetic frozen equivalents of the audit's live fixtures: an approved poll
 * with a PUBLISHED twelve-task-style plan and zero ballots, an ordinary
 * approved poll without a publication, a VOTING plan and a DISCUSSION poll.
 * The page is called as a server component and rendered to static markup; the
 * data reads and server-action modules are replaced so no runtime is touched.
 */

type Viewer = { id: string; displayName: string; username: string } | null;

const state = vi.hoisted(() => ({
  viewer: null as Viewer,
  view: null as unknown,
  publication: null as unknown,
  members: [] as unknown[],
  channels: [] as unknown[],
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  usePathname: () => '/p/demo/proposals/prop-1',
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
    getScopedProposalView: async () => state.view,
    loadProjectWorkspace: async () => ({ project: PROJECT, channels: state.channels, members: state.members, rail: [] }),
    getTaskPublication: async () => state.publication,
  }),
  saveApp: async () => undefined,
}));
vi.mock('../app/p/[projectSlug]/proposals/[proposalId]/decision-actions', () => ({ decideAction: async () => undefined }));
vi.mock('../app/p/[projectSlug]/proposals/[proposalId]/task-actions', () => ({ toTaskAction: async () => undefined }));

import ProposalPage from '../app/p/[projectSlug]/proposals/[proposalId]/page';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const PROJECT = { id: 'proj-1', slug: 'demo', name: 'Demo project', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' };
const MAINTAINER = { id: 'u-maint', displayName: 'Mai', username: 'mai' };
const MEMBER = { id: 'u-member', displayName: 'Mel', username: 'mel' };
const MEMBERS = [
  { userId: 'u-maint', role: 'MAINTAINER', displayName: 'Mai', sponsored: false },
  { userId: 'u-member', role: 'MEMBER', displayName: 'Mel', sponsored: false },
];
const CHANNELS = [{ id: 'ch-1', name: 'proposals' }];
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
const OPTIONS = [
  { id: 'o-yes', key: 'yes', label: 'Yes', explanation: 'Adopt the founding plan as frozen.', estimatedTokens: null, estimatedDeveloperMinutes: null, risks: [], sortOrder: 0 },
  { id: 'o-no', key: 'no', label: 'No', explanation: 'Keep the current arrangement.', estimatedTokens: null, estimatedDeveloperMinutes: null, risks: [], sortOrder: 1 },
];
const SHORT_BODY = 'Short original prose that must survive unchanged.';
const LONG_BODY = ['## Why', ...Array.from({ length: 24 }, (_, index) => `Paragraph ${index + 1} of the original authored proposal body, kept in full and never summarised.`)].join('\n\n');
const BODY_END = 'Paragraph 24 of the original authored proposal body';
const OPENED_AT = 1_750_000_000_000;

function task(taskId: string, title: string) {
  return {
    taskId,
    revisionId: `rev-${taskId}`,
    revision: 1,
    fields: {
      title,
      goal: `Goal of ${title}.`,
      body: `Steps for ${title}.`,
      acceptanceCriteria: [`${title} is observable.`],
      repositoryId: null,
      baseSha: null,
      allowedPaths: [],
      prohibitedPaths: [],
      requiredCommands: [],
      networkPolicy: 'none',
      secretScope: [],
      maxExecutionPermissions: [],
      expectedArtifactType: null,
    },
    modelRequirement: null,
    dependsOnTaskIds: [],
  };
}

function providerPassedReview(requestId: string, snapshotHash: string) {
  return {
    requestId,
    snapshotHash,
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    status: 'PASSED',
    startedAt: OPENED_AT,
    summary: 'Recorded review summary: plan text is clear enough to publish.',
    limitations: ['Textual screening only; no code was executed.'],
    findings: [{ taskId: 'task-2', category: 'clarity', severity: 'advisory', detail: 'Name the expected output of task two.' }],
    evidence: {
      kind: 'provider',
      source: 'codex_cli',
      reviewer: 'TANDUNA_CODEX_PROCESS',
      requestedModel: 'gpt-6-astra',
      requestedEffort: 'low',
      requestedServiceTier: 'default',
      observedModel: null,
      runId: 'run-1',
      cliVersion: '1.0.0',
      startedAt: OPENED_AT,
      receivedAt: OPENED_AT + 1,
      startupNotices: [],
      outputText: 'ok',
      outputSha256: 'a'.repeat(64),
      usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 },
    },
  };
}

function changesRequestedReview(requestId: string, snapshotHash: string) {
  return {
    requestId,
    snapshotHash,
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    status: 'CHANGES_REQUESTED',
    startedAt: OPENED_AT,
    summary: 'Recorded review summary: correct task two before resubmitting.',
    limitations: ['This review reads text only.'],
    findings: [{ taskId: 'task-2', category: 'acceptance', severity: 'blocking', detail: 'Add a checkable acceptance criterion to task two.' }],
    evidence: {
      kind: 'provider',
      responseId: 'resp-1',
      requestedModel: 'gpt-6-astra',
      model: 'gpt-6-astra',
      providerCreatedAtSeconds: 1,
      receivedAt: OPENED_AT + 1,
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    },
  };
}

/** Task titles in roadmap order; the first two keep the names the assertions read. */
function taskTitle(index: number): string {
  return index === 0 ? 'Frozen first task' : index === 1 ? 'Frozen second task' : `Frozen task ${index + 1}`;
}

function publication(status: 'SUBMITTED' | 'REVIEWED' | 'PUBLISHED' | 'REJECTED', review = providerPassedReview, taskCount = 2) {
  const snapshotHash = `hash-${status.toLowerCase()}`;
  return {
    id: 'pub-1',
    projectId: PROJECT.id,
    proposalId: 'prop-1',
    optionKey: 'yes',
    status,
    request: {
      requestId: 'req-1',
      snapshotHash,
      snapshot: {
        schemaVersion: 1,
        projectId: PROJECT.id,
        approval: { proposalId: 'prop-1', proposalRevision: 1, optionKey: 'yes', title: 'Founding plan', body: SHORT_BODY },
        tasks: Array.from({ length: taskCount }, (_, index) => task(`task-${index + 1}`, taskTitle(index))),
      },
    },
    review: review('req-1', snapshotHash),
    reviewAttempt: null,
    createdBy: 'u-maint',
    createdAt: OPENED_AT,
    publishedAt: status === 'PUBLISHED' ? OPENED_AT + 2 : null,
  };
}

function scenario(input: {
  status: string;
  viewer?: Viewer;
  canMaintain?: boolean;
  publication?: ReturnType<typeof publication> | null;
  body?: string;
  approvedOptionKey?: string | null;
  currentViewerWeight?: number | null;
  totalVotes?: number;
}) {
  const pub = input.publication ?? null;
  const status = input.status;
  const open = status === 'VOTING';
  const closed = !['DRAFT', 'DISCUSSION', 'VOTING'].includes(status);
  const voteSnapshot = open || closed
    ? [{ userId: 'u-member', role: 'MEMBER', roleWeight: 0, tenureWeight: 0, totalWeight: 1 }]
    : [];
  state.viewer = input.viewer ?? null;
  state.members = MEMBERS;
  state.channels = CHANNELS;
  state.publication = pub;
  state.view = {
    publicationId: pub ? pub.id : null,
    project: PROJECT,
    proposal: {
      id: 'prop-1',
      authorUserId: 'u-author',
      title: 'Founding plan',
      body: input.body ?? SHORT_BODY,
      status,
      revision: 1,
      approvedOptionKey: input.approvedOptionKey === undefined ? (status === 'DECIDED_APPROVED' ? 'yes' : null) : input.approvedOptionKey,
      pollMode: 'WEIGHTED',
      pollPolicy: EQUAL_POLICY,
      advisory: null,
      voteOpenedAt: open || closed ? OPENED_AT : null,
      voteSnapshot,
    },
    options: OPTIONS,
    votes: [],
    yes: 0,
    no: 0,
    weightedTallies: OPTIONS.map((option) => ({ optionKey: option.key, ballots: 0, weight: 0 })),
    weightedOutcome: { kind: 'NO_VOTES', optionKeys: [], weight: 0 },
    totalVotes: input.totalVotes ?? 0,
    totalWeight: 0,
    currentViewerWeight: input.currentViewerWeight ?? null,
    canMaintain: input.canMaintain ?? false,
  };
}

async function render(query: Record<string, string> = {}): Promise<string> {
  const element = await ProposalPage({
    params: Promise.resolve({ projectSlug: 'demo', proposalId: 'prop-1' }),
    searchParams: Promise.resolve(query),
  });
  return renderToStaticMarkup(element);
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

function assertOrder(html: string, markers: string[], why: string) {
  let last = -1;
  for (const marker of markers) {
    const at = html.indexOf(marker);
    assert.ok(at >= 0, `${why}: "${marker}" must render`);
    assert.ok(at > last, `${why}: "${marker}" must come after the previous marker`);
    last = at;
  }
}

/** The sections every detail must still carry, exactly once, in reading order. */
function assertSkeleton(html: string, why: string) {
  assertOrder(html, ['id="poll-title"', 'class="td-standing"', 'id="weighting-title"', 'id="discuss-title"'], why);
  for (const id of ['poll-title', 'weighting-title', 'discuss-title']) {
    assert.equal(count(html, `id="${id}"`), 1, `${why}: id ${id} is unique`);
  }
  assert.equal(count(html, 'class="td-standing"'), 1, `${why}: one compact standing block`);
  const view = state.view as { canMaintain: boolean; proposal: { status: string } };
  assert.equal(count(html, '<summary>Decision'), view.canMaintain ? 1 : 0, `${why}: decision controls belong only to maintainers`);
  if (view.canMaintain) assertOrder(html, ['id="poll-title"', '<summary>Decision'], `${why}: ballot before maintainer act`);
  assert.ok(html.includes('href="/p/demo/channels/ch-1"'), `${why}: discuss link retained`);
  assert.ok(html.includes('>Rules<'), `${why}: rules retained`);
  assert.ok(html.includes('<h2 id="poll-title" tabindex="-1" class="scroll-mt-36 md:scroll-mt-20">'), `${why}: poll heading is a native focus target`);
  assert.ok(html.includes('<h2 id="discuss-title" tabindex="-1" class="scroll-mt-36 md:scroll-mt-20">'), `${why}: discuss heading is a native focus target`);
  assert.ok(html.includes('<h2 id="weighting-title">'), `${why}: weighting heading unchanged`);
  assert.equal(count(html, 'tabindex="-1"'), state.publication ? 3 : 2, `${why}: exact poll/discuss and optional plan targets`);
  if (state.publication) {
    assert.ok(html.includes('id="plan-title" tabindex="-1"'), `${why}: actual plan target`);
    assertOrder(html, ['id="poll-title"', 'id="plan-title"'], `${why}: plan follows ballot`);
  }
  assert.ok(!html.includes('onclick') && !html.includes('onfocus'), `${why}: no scripted focus handling`);
}

/** Markers that exist only inside the frozen plan view, never in the maintainer link list. */
const PLAN_HEADING = '>Quests in this plan<';
const PLAN_FIRST_TASK = '1. Frozen first task';
const MAINTAINER_TASK_LINK = 'href="/p/demo/tasks/task-1"';
const TASKS_SUMMARY = '<summary>Quests <span class="td-details-note">';

const ROADMAP = 'href="/projects/demo/roadmap"';
const STALE_NEXT = 'A maintainer turns it into a quest.';
const PUBLISHED_NEXT = 'Read the published quests.';

/* Publication truth ---------------------------------------------------------- */

test('approved poll with a PUBLISHED plan: truthful next step, roadmap link, facts and frozen plan retained, no anonymous control', async () => {
  scenario({ status: 'DECIDED_APPROVED', publication: publication('PUBLISHED') });
  const html = await render();
  assertSkeleton(html, 'published anonymous');
  assert.ok(html.includes(PUBLISHED_NEXT), 'published instruction present');
  assert.ok(html.includes(ROADMAP), 'roadmap destination present');
  assert.ok(new RegExp(`<a[^>]*${ROADMAP.replace(/[/]/g, '\\/')}[^>]*>Roadmap</a>`).test(html), 'roadmap link label is the one word Roadmap');
  assert.ok(!html.includes(STALE_NEXT), 'stale future task-creation sentence gone');
  assert.ok(!html.includes('Create a draft quest'), 'no conversion wording for a published plan');
  assert.ok(!html.includes('publishes the quests'), 'publication box no longer describes publication as future');
  assert.ok(html.includes('Quest instructions are kept exactly as reviewed'), 'full plan preserves exact reviewed option');
  // Facts the audit says must stay exactly as they were.
  assert.ok(html.includes('Approved by a maintainer.'), 'decision fact retained');
  assert.ok(html.includes('No ballots were cast.'), 'zero-ballot fact retained');
  assert.ok(html.includes('0 ballots'), 'ballot count retained');
  assert.ok(html.includes('Voting has closed.'), 'closed standing retained');
  assert.ok(!html.includes('Approved and delivered.') && !html.includes('Work under way.'), 'no implementation progress or completion is claimed');
  // Original body, frozen plan, review text and options survive.
  assert.ok(html.includes(SHORT_BODY), 'authored body retained');
  assert.ok(html.includes('Frozen first task') && html.includes('Frozen second task'), 'frozen tasks retained');
  assert.ok(html.includes('hash-published'), 'snapshot hash retained');
  assert.ok(html.includes('plan text is clear enough to publish.'), 'review summary retained');
  assert.ok(html.includes('Name the expected output of task two.'), 'review finding retained');
  assert.ok(html.includes('Textual screening only'), 'review limitation retained');
  assert.ok(html.includes('Adopt the founding plan as frozen.') && html.includes('Keep the current arrangement.'), 'options retained');
  // Anonymous: no form, no ballot inputs, no maintainer links.
  assert.ok(!html.includes('<form'), 'anonymous viewer gets no form');
  assert.ok(!html.includes('name="option"'), 'no ballot input');
  assert.ok(!html.includes('/proposals/prop-1/tasks'), 'no maintainer plan link');
  assert.ok(!html.includes('href="/p/demo/tasks/task-1"'), 'no workspace task links for anonymous');
  // Long content: outcome and anchors precede full body; ballot precedes the full frozen plan.
  assertOrder(html, [PUBLISHED_NEXT, 'href="#poll-title"', 'href="#plan-title"', 'href="#discuss-title"', SHORT_BODY, 'id="poll-title"', 'class="td-standing"', PLAN_HEADING, PLAN_FIRST_TASK], 'published order');
  assert.ok(html.includes('2. Frozen second task'), 'full plan keeps every numbered task');
  assert.ok(html.includes('>Options<') && html.includes('>Discuss<'), 'anchor labels');
  assert.ok(html.includes('aria-label="On this page"'), 'anchors are a labelled nav');
});

test('approved poll with a PUBLISHED plan, viewed by a maintainer: still no conversion form, plan links retained', async () => {
  scenario({ status: 'DECIDED_APPROVED', publication: publication('PUBLISHED'), viewer: MAINTAINER, canMaintain: true });
  const html = await render();
  assertSkeleton(html, 'published maintainer');
  assert.ok(html.includes(PUBLISHED_NEXT) && html.includes(ROADMAP), 'published next step for the maintainer too');
  assert.ok(!html.includes(STALE_NEXT), 'no stale sentence');
  assert.ok(!html.includes('Create quest draft from proposal'), 'no draft conversion for a published plan');
  assert.ok(!html.includes('<form'), 'no mutation form remains for a decided, published poll');
  assert.ok(html.includes('Open submitted quest plan'), 'existing maintainer plan link retained');
  assert.ok(html.includes(MAINTAINER_TASK_LINK) && html.includes('href="/p/demo/tasks/task-2"'), 'maintainer task list retained');
  // A two-task list stays in the maintainer publication box after the ballot; the full plan follows.
  assert.ok(!html.includes(TASKS_SUMMARY), 'short list needs no disclosure');
  assertOrder(html, [SHORT_BODY, 'id="poll-title"', '<summary>Decision', 'Linked quest publication', MAINTAINER_TASK_LINK, PLAN_HEADING, PLAN_FIRST_TASK, 'Revision 1.'], 'body and ballot precede maintainer links and full plan');
});

test('ordinary approved poll without a publication keeps the maintainer conversion and no anonymous action', async () => {
  scenario({ status: 'DECIDED_APPROVED', viewer: MAINTAINER, canMaintain: true });
  const maintainer = await render();
  assertSkeleton(maintainer, 'ordinary maintainer');
  assert.ok(maintainer.includes(STALE_NEXT), 'ordinary approval keeps the existing next line');
  assert.ok(maintainer.includes('Create a draft quest from the recorded decision.'), 'conversion explanation retained');
  assert.ok(maintainer.includes('Create quest draft from proposal'), 'conversion action retained');
  assert.ok(maintainer.includes('<form'), 'conversion is a real server-action form');
  assert.ok(!maintainer.includes(PUBLISHED_NEXT) && !maintainer.includes(ROADMAP), 'no published wording or roadmap without a publication');
  assert.ok(!maintainer.includes('href="#poll-title"'), 'short content needs no anchors');
  assertOrder(maintainer, [SHORT_BODY, 'id="poll-title"', 'class="td-standing"', '<summary>Decision', 'Create quest draft from proposal'], 'ordinary maintainer order');

  scenario({ status: 'DECIDED_APPROVED' });
  const anonymous = await render();
  assertSkeleton(anonymous, 'ordinary anonymous');
  assert.ok(anonymous.includes(STALE_NEXT), 'same next line for anonymous');
  assert.ok(!anonymous.includes('<summary>Decision'), 'anonymous sees outcome, not maintainer-only conversion controls');
  assert.ok(!anonymous.includes('<form') && !anonymous.includes('Create quest draft from proposal'), 'no action for anonymous');
  assert.ok(!anonymous.includes(ROADMAP), 'no roadmap link');
  assert.ok(anonymous.includes('Approved by a maintainer.') && anonymous.includes('No ballots were cast.'), 'facts retained');
});

test('approved poll whose frozen plan is REVIEWED but not published keeps its actual state', async () => {
  scenario({ status: 'DECIDED_APPROVED', publication: publication('REVIEWED'), viewer: MAINTAINER, canMaintain: true });
  const html = await render();
  assertSkeleton(html, 'reviewed not published');
  assert.ok(html.includes('The linked quest plan is reviewed; its quests are not published.'), 'actual publication state shown');
  assert.ok(!html.includes(PUBLISHED_NEXT) && !html.includes(ROADMAP), 'no published wording');
  assert.ok(!html.includes(STALE_NEXT), 'no ordinary conversion sentence for a frozen plan');
  assert.ok(!html.includes('Create quest draft from proposal'), 'frozen plan never offers the draft conversion');
  assert.ok(html.includes('publishes the quests'), 'prospective publication text retained until published');
  assert.ok(html.includes(PLAN_HEADING) && html.includes(PLAN_FIRST_TASK), 'frozen plan retained');
});

/* Other statuses and review failures --------------------------------------- */

test('rejected and deferred keep their distinct decision and next lines', async () => {
  scenario({ status: 'DECIDED_REJECTED' });
  const rejected = await render();
  assertSkeleton(rejected, 'rejected');
  assert.ok(rejected.includes('Rejected by a maintainer.') && rejected.includes('Nothing further.'), 'rejected wording');
  assert.ok(!rejected.includes(ROADMAP) && !rejected.includes(STALE_NEXT), 'no approval wording');

  scenario({ status: 'DEFERRED' });
  const deferred = await render();
  assertSkeleton(deferred, 'deferred');
  assert.ok(deferred.includes('Deferred.') && deferred.includes('A maintainer resumes or closes it.'), 'deferred wording');
});

test('a plan whose review requested changes never offers Open voting; a passed provider review does', async () => {
  scenario({ status: 'DISCUSSION', publication: publication('REVIEWED', changesRequestedReview), viewer: MAINTAINER, canMaintain: true });
  const failed = await render();
  assertSkeleton(failed, 'changes requested');
  assert.ok(!failed.includes('>Open voting</button>'), 'no Open voting control when the review did not pass');
  assert.ok(failed.includes('correct task two before resubmitting.'), 'review summary retained');
  assert.ok(failed.includes('Add a checkable acceptance criterion to task two.'), 'blocking finding retained');
  assert.ok(failed.includes('A maintainer opens voting.'), 'discussion next line retained');
  assert.ok(!failed.includes('Sign in to vote when this poll opens.'), 'maintainer is not told to sign in');

  scenario({ status: 'DISCUSSION', publication: publication('REVIEWED'), viewer: MAINTAINER, canMaintain: true });
  const passed = await render();
  assert.ok(passed.includes('>Open voting</button>'), 'Open voting control with a passed provider review');
  // The maintainer link list precedes its action, but the body and ballot come first.
  assertOrder(passed, [SHORT_BODY, 'id="poll-title"', '<summary>Decision', MAINTAINER_TASK_LINK, '>Open voting</button>', PLAN_HEADING, PLAN_FIRST_TASK], 'body before ballot before maintainer actions before long plan');
});

test('a long maintainer task list closes into a native Tasks disclosure after the action controls', async () => {
  const eight = publication('REVIEWED', providerPassedReview, 8);
  scenario({ status: 'DISCUSSION', publication: eight, viewer: MAINTAINER, canMaintain: true });
  const html = await render();
  assertSkeleton(html, 'long list maintainer');
  assert.ok(html.includes(`${TASKS_SUMMARY}8</span></summary>`), 'one-word Tasks summary with the count');
  assert.equal(count(html, TASKS_SUMMARY), 1, 'one task-list disclosure');
  const taskDisclosure = html.match(/<details([^>]*)><summary>Quests /);
  assert.ok(taskDisclosure, 'task links are inside native details');
  assert.ok(!taskDisclosure[1]!.includes('open'), 'task-list disclosure starts closed');
  for (let index = 1; index <= 8; index += 1) {
    assert.ok(html.includes(`href="/p/demo/tasks/task-${index}"`), `link to task ${index} retained`);
    assert.ok(html.includes(taskTitle(index - 1)), `title of task ${index} retained`);
  }
  assertOrder(html, [SHORT_BODY, 'id="poll-title"', '<summary>Decision', 'Linked quest publication', '>Open voting</button>', TASKS_SUMMARY, MAINTAINER_TASK_LINK, PLAN_HEADING, PLAN_FIRST_TASK, '8. Frozen task 8'], 'actions precede the disclosure; the full plan still follows the body');
  assert.ok(html.indexOf(MAINTAINER_TASK_LINK) > html.indexOf('>Open voting</button>'), 'no task links sit between the status and the action');
  assert.equal(count(html, MAINTAINER_TASK_LINK), 1, 'links are moved, not duplicated');

  // Anonymous: no disclosure and no workspace task links, full plan still shown.
  scenario({ status: 'DISCUSSION', publication: eight });
  const anonymous = await render();
  assert.ok(!anonymous.includes(TASKS_SUMMARY) && !anonymous.includes('/p/demo/tasks/'), 'anonymous viewer gets no maintainer task links');
  assert.ok(anonymous.includes(PLAN_FIRST_TASK) && anonymous.includes('8. Frozen task 8'), 'anonymous still reads the full frozen plan');

  // Six tasks: the existing in-box list is unchanged.
  scenario({ status: 'DISCUSSION', publication: publication('REVIEWED', providerPassedReview, 6), viewer: MAINTAINER, canMaintain: true });
  const six = await render();
  assert.ok(!six.includes(TASKS_SUMMARY), 'six tasks stay in the publication box');
  assertOrder(six, ['Linked quest publication', MAINTAINER_TASK_LINK, 'href="/p/demo/tasks/task-6"', '>Open voting</button>'], 'short list keeps its place');
});

/* Voting order and guards ---------------------------------------------------- */

test('long VOTING plan: full body precedes anonymous standing and frozen plan; no ballot form', async () => {
  scenario({ status: 'VOTING', publication: publication('REVIEWED'), body: LONG_BODY });
  const html = await render();
  assertSkeleton(html, 'voting anonymous');
  assert.ok(html.includes('Sign in to vote.'), 'anonymous guidance retained');
  assertOrder(html, ['href="#poll-title"', '>Ballot<', 'href="#plan-title"', 'href="#discuss-title"', '<h3>Why</h3>', BODY_END, 'id="poll-title"', 'Sign in to vote.', PLAN_HEADING, PLAN_FIRST_TASK, 'id="discuss-title"'], 'voting order');
  assert.ok(!html.includes('<form') && !html.includes('name="option"'), 'no ballot for anonymous');
  assert.ok(!html.includes('Record the decision'), 'no decision control for anonymous');
  assert.ok(html.includes('No ballots yet.'), 'running result retained');
  assert.ok(html.includes(BODY_END), 'long body retained in full');
});

test('long VOTING plan for an eligible member: full body before standing and authoritative ballot', async () => {
  scenario({ status: 'VOTING', publication: publication('REVIEWED'), body: LONG_BODY, viewer: MEMBER, currentViewerWeight: 1 });
  const html = await render();
  assertSkeleton(html, 'voting member');
  assert.ok(html.includes('Choose an option and cast your ballot.'), 'can-vote standing');
  assert.equal(count(html, 'href="#poll-title"'), 1, 'one useful Ballot anchor');
  assert.ok(!html.includes('Go to the ballot'), 'duplicate standing jump removed');
  assert.equal(count(html, 'name="option"'), 2, 'one radio per option in the single ballot form');
  assert.equal(count(html, '<form'), 1, 'exactly one form: the ballot');
  assert.ok(html.includes('Cast ballot'), 'ballot submit retained');
  assertOrder(html, [BODY_END, 'id="poll-title"', 'Choose an option and cast your ballot.', 'name="option"', PLAN_HEADING], 'ballot form stays with the options after the body');
  assert.ok(!html.includes('Record the decision'), 'member sees no maintainer control');
});

test('short discussion poll without a plan: no anchors, body before standing and options', async () => {
  scenario({ status: 'DISCUSSION' });
  const html = await render();
  assertSkeleton(html, 'discussion anonymous');
  assert.ok(!html.includes('aria-label="On this page"'), 'no anchors for short content');
  assert.ok(html.includes('Sign in to vote when this poll opens.'), 'before-phase guidance');
  assertOrder(html, [SHORT_BODY, 'id="poll-title"', 'Sign in to vote when this poll opens.', 'Adopt the founding plan as frozen.'], 'discussion order');
  assert.ok(!html.includes('<form'), 'no form for anonymous');
});


test('retains notices before the body and preserves reviewed-option decision inputs', async () => {
  scenario({ status: 'VOTING', publication: publication('REVIEWED'), viewer: MAINTAINER, canMaintain: true });
  for (const [notice, text] of [['analysis-saved', 'Analysis saved.'], ['changed', 'Your last action was not applied.'], ['choose', 'before casting your ballot.']]) {
    const html = await render({ notice: notice! });
    assert.ok(html.includes('role="status"') && html.includes(text!));
    assertOrder(html, [text!, SHORT_BODY, 'id="poll-title"', '<summary>Decision'], 'receipt/body/ballot/decision order');
    const select = html.match(/<select[^>]*name="approvedOptionKey"[\s\S]*?<\/select>/)?.[0];
    assert.ok(select?.includes('value="yes"'), 'reviewed option stays available');
    assert.ok(!select?.includes('value="no"'), 'unreviewed option cannot be approved');
    assert.ok(html.includes('name="approved" value="yes"') && html.includes('name="approved" value="no"'));
    assert.ok(html.includes('name="proposalId" value="prop-1"') && html.includes('name="slug" value="demo"'));
    assert.ok(html.includes('Closes voting. The tally stays visible.'));
  }
});

/* The page's new client boundary must carry only display data. These are read-only fixtures. */
function displayRecord(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

test('proposal display projection excludes unrelated records and provider metadata without mutating inputs', async () => {
  scenario({ status: 'VOTING', viewer: MEMBER, currentViewerWeight: 1, publication: publication('REVIEWED') });
  // scenario intentionally reuses PROJECT/OPTIONS/MEMBERS; isolate every injected record first.
  state.view = structuredClone(state.view);
  state.publication = structuredClone(state.publication);
  state.members = structuredClone(state.members);
  state.channels = structuredClone(state.channels);
  const view = displayRecord(state.view);
  const proposal = displayRecord(view.proposal);
  const plan = displayRecord(state.publication);
  const marker = 'PRIVATE_PROJECTION_SENTINEL';
  displayRecord(view.project).unrelated = marker;
  proposal.authorUserId = marker;
  proposal.unrelated = marker;
  view.votes = [{ userId: 'other', option: 'no', unrelated: marker }];
  const options = view.options as Record<string, unknown>[];
  options[0] = {
    ...options[0],
    unrelated: marker,
    estimatedTokens: { min: 1200, max: 2400, basis: 'Expected work', provenance: 'Human estimate', unrelated: marker },
  };
  proposal.advisory = {
    recommendedOptionKey: 'yes', explanation: 'Saved recommendation', source: 'Human',
    model: 'Manual', provenance: 'Local fixture', unrelated: marker,
  };
  const snapshot = proposal.voteSnapshot as Record<string, unknown>[];
  snapshot[0] = { ...snapshot[0], unrelated: marker };
  displayRecord(proposal.pollPolicy).unrelated = marker;
  state.members = [
    ...state.members.map((member) => ({ ...displayRecord(member), unrelated: marker })),
    { userId: 'not-in-roster', role: 'MEMBER', displayName: marker },
  ];
  state.channels = state.channels.map((channel) => ({ ...displayRecord(channel), unrelated: marker }));
  plan.createdBy = marker;
  const request = displayRecord(plan.request);
  request.requestId = marker;
  displayRecord(displayRecord(request.snapshot).approval).body = marker;
  const evidence = displayRecord(displayRecord(plan.review).evidence);
  evidence.outputText = marker;
  evidence.startupNotices = [marker];
  const before = structuredClone({ view: state.view, publication: state.publication, members: state.members, channels: state.channels });
  const element = await ProposalPage({
    params: Promise.resolve({ projectSlug: 'demo', proposalId: 'prop-1' }),
    searchParams: Promise.resolve({}),
  });
  const props = element.props as { display: ProposalDetailDisplay; actions: ProposalDetailActions };
  const serialized = JSON.stringify(props.display);
  assert.ok(!serialized.includes(marker));
  assert.ok(!serialized.includes('revisionId'));
  assert.ok(serialized.includes('Frozen first task'));
  assert.ok(serialized.includes('Name the expected output of task two.'));
  assert.deepEqual({ view: state.view, publication: state.publication, members: state.members, channels: state.channels }, before);
  assert.deepEqual(Object.keys(props.actions).sort(), ['castBallot', 'decide', 'openVoting', 'toTask']);
  assert.equal(props.actions.castBallot.name, 'castBallotAction');
  assert.equal(props.actions.openVoting.name, 'openVotingAction');
  assert.equal(props.actions.decide.name, 'decideAction');
  assert.equal(props.actions.toTask.name, 'toTaskAction');
});

test('projected proposal rules do not sort or format dates during client rendering', async () => {
  scenario({ status: 'VOTING', viewer: MEMBER, currentViewerWeight: 1 });
  state.view = structuredClone(state.view);
  const proposal = displayRecord(displayRecord(state.view).proposal);
  proposal.voteSnapshot = [
    { userId: 'a', role: 'MEMBER', roleWeight: 0, tenureWeight: 0, totalWeight: 1 },
    { userId: 'z', role: 'MEMBER', roleWeight: 0, tenureWeight: 0, totalWeight: 1 },
  ];
  state.members = [
    { userId: 'a', displayName: 'Änne', role: 'MEMBER' },
    { userId: 'z', displayName: 'Zed', role: 'MEMBER' },
  ];
  const element = await ProposalPage({
    params: Promise.resolve({ projectSlug: 'demo', proposalId: 'prop-1' }),
    searchParams: Promise.resolve({}),
  });
  const compare = String.prototype.localeCompare;
  const format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format');
  assert.ok(format);
  try {
    String.prototype.localeCompare = () => { throw new Error('Client roster collation must not run'); };
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
      configurable: true,
      get() { throw new Error('Client roster date formatting must not run'); },
    });
    const html = renderToStaticMarkup(element);
    assert.ok(html.includes('Änne') && html.includes('Zed'));
  } finally {
    String.prototype.localeCompare = compare;
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', format);
  }
});
