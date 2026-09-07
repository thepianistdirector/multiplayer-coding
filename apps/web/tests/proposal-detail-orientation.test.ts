import { afterAll, beforeAll, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/*
 * Proposal detail orientation: the viewer's standing and the recorded decision
 * render before the long authored body and frozen plan; the Next line is true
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

async function render(): Promise<string> {
  const element = await ProposalPage({
    params: Promise.resolve({ projectSlug: 'demo', proposalId: 'prop-1' }),
    searchParams: Promise.resolve({}),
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
  assertOrder(html, ['Your vote', 'id="decision-title"', 'id="poll-title"', 'id="weighting-title"', 'id="discuss-title"'], why);
  for (const id of ['decision-title', 'poll-title', 'weighting-title', 'discuss-title']) {
    assert.equal(count(html, `id="${id}"`), 1, `${why}: id ${id} is unique`);
  }
  assert.equal(count(html, 'class="td-power"'), 1, `${why}: one standing block`);
  assert.equal(count(html, '>Decision<'), 1, `${why}: one decision heading`);
  assert.ok(html.includes('href="/p/demo/channels/ch-1"'), `${why}: discuss link retained`);
  assert.ok(html.includes('How ballots count'), `${why}: rules retained`);
  // Anchor destinations take programmatic focus and clear the sticky chrome: two stacked bars (115px) below md,
  // the single header from md. Other groups are untouched.
  assert.ok(html.includes('<h2 id="poll-title" tabindex="-1" class="scroll-mt-36 md:scroll-mt-20">'), `${why}: poll heading is a native focus target`);
  assert.ok(html.includes('<h2 id="discuss-title" tabindex="-1" class="scroll-mt-36 md:scroll-mt-20">'), `${why}: discuss heading is a native focus target`);
  assert.ok(html.includes('<h2 id="weighting-title">'), `${why}: weighting heading unchanged`);
  assert.ok(html.includes('<h2 id="decision-title">'), `${why}: decision heading unchanged`);
  assert.equal(count(html, 'tabindex="-1"'), 2, `${why}: exactly the two anchor targets carry tabindex`);
  assert.ok(!html.includes('onclick') && !html.includes('onfocus'), `${why}: no scripted focus handling`);
}

/** Markers that exist only inside the frozen plan view, never in the maintainer link list. */
const PLAN_HEADING = '>Frozen task plan<';
const PLAN_FIRST_TASK = '1. Frozen first task';
const MAINTAINER_TASK_LINK = 'href="/p/demo/tasks/task-1"';
const TASKS_SUMMARY = '<summary>Tasks <span class="td-details-note">';

const ROADMAP = 'href="/projects/demo/roadmap"';
const STALE_NEXT = 'A maintainer turns it into a task.';
const PUBLISHED_NEXT = 'Read the published tasks.';

/* Publication truth ---------------------------------------------------------- */

test('approved poll with a PUBLISHED plan: truthful next step, roadmap link, facts and frozen plan retained, no anonymous control', async () => {
  scenario({ status: 'DECIDED_APPROVED', publication: publication('PUBLISHED') });
  const html = await render();
  assertSkeleton(html, 'published anonymous');
  assert.ok(html.includes(PUBLISHED_NEXT), 'published instruction present');
  assert.ok(html.includes(ROADMAP), 'roadmap destination present');
  assert.ok(new RegExp(`<a[^>]*${ROADMAP.replace(/[/]/g, '\\/')}[^>]*>Roadmap</a>`).test(html), 'roadmap link label is the one word Roadmap');
  assert.ok(!html.includes(STALE_NEXT), 'stale future task-creation sentence gone');
  assert.ok(!html.includes('Create a draft task'), 'no conversion wording for a published plan');
  assert.ok(!html.includes('publishes the tasks'), 'publication box no longer describes publication as future');
  assert.ok(html.includes('Its tasks are published.'), 'publication box states the actual state');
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
  // Long content: anchors present, one word each, before the standing block; standing before the body and the plan.
  assertOrder(html, ['href="#poll-title"', 'href="#discuss-title"', 'Your vote', 'id="decision-title"', PUBLISHED_NEXT, SHORT_BODY, PLAN_HEADING, PLAN_FIRST_TASK, 'id="poll-title"'], 'published order');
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
  assert.ok(!html.includes('Create task draft from proposal'), 'no draft conversion for a published plan');
  assert.ok(!html.includes('<form'), 'no mutation form remains for a decided, published poll');
  assert.ok(html.includes('Open submitted task plan'), 'existing maintainer plan link retained');
  assert.ok(html.includes(MAINTAINER_TASK_LINK) && html.includes('href="/p/demo/tasks/task-2"'), 'maintainer task list retained');
  // A two-task list stays in the publication box before the body; the full plan details still follow the body.
  assert.ok(!html.includes(TASKS_SUMMARY), 'short list needs no disclosure');
  assertOrder(html, ['Linked task publication', MAINTAINER_TASK_LINK, SHORT_BODY, PLAN_HEADING, PLAN_FIRST_TASK, 'Frozen revision 1.'], 'maintainer links before the body, full plan after it');
});

test('ordinary approved poll without a publication keeps the maintainer conversion and no anonymous action', async () => {
  scenario({ status: 'DECIDED_APPROVED', viewer: MAINTAINER, canMaintain: true });
  const maintainer = await render();
  assertSkeleton(maintainer, 'ordinary maintainer');
  assert.ok(maintainer.includes(STALE_NEXT), 'ordinary approval keeps the existing next line');
  assert.ok(maintainer.includes('Create a draft task from the recorded decision.'), 'conversion explanation retained');
  assert.ok(maintainer.includes('Create task draft from proposal'), 'conversion action retained');
  assert.ok(maintainer.includes('<form'), 'conversion is a real server-action form');
  assert.ok(!maintainer.includes(PUBLISHED_NEXT) && !maintainer.includes(ROADMAP), 'no published wording or roadmap without a publication');
  assert.ok(!maintainer.includes('href="#poll-title"'), 'short content needs no anchors');
  assertOrder(maintainer, ['Your vote', 'id="decision-title"', 'Create task draft from proposal', SHORT_BODY, 'id="poll-title"'], 'ordinary maintainer order');

  scenario({ status: 'DECIDED_APPROVED' });
  const anonymous = await render();
  assertSkeleton(anonymous, 'ordinary anonymous');
  assert.ok(anonymous.includes(STALE_NEXT), 'same next line for anonymous');
  assert.ok(anonymous.includes('Create a draft task from the recorded decision.'), 'explanation shown');
  assert.ok(!anonymous.includes('<form') && !anonymous.includes('Create task draft from proposal'), 'no action for anonymous');
  assert.ok(!anonymous.includes(ROADMAP), 'no roadmap link');
  assert.ok(anonymous.includes('Approved by a maintainer.') && anonymous.includes('No ballots were cast.'), 'facts retained');
});

test('approved poll whose frozen plan is REVIEWED but not published keeps its actual state', async () => {
  scenario({ status: 'DECIDED_APPROVED', publication: publication('REVIEWED'), viewer: MAINTAINER, canMaintain: true });
  const html = await render();
  assertSkeleton(html, 'reviewed not published');
  assert.ok(html.includes('The linked task plan is reviewed; its tasks are not published.'), 'actual publication state shown');
  assert.ok(!html.includes(PUBLISHED_NEXT) && !html.includes(ROADMAP), 'no published wording');
  assert.ok(!html.includes(STALE_NEXT), 'no ordinary conversion sentence for a frozen plan');
  assert.ok(!html.includes('Create task draft from proposal'), 'frozen plan never offers the draft conversion');
  assert.ok(html.includes('publishes the tasks'), 'prospective publication text retained until published');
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
  assert.ok(!failed.includes('>Open voting<'), 'no Open voting control when the review did not pass');
  assert.ok(failed.includes('correct task two before resubmitting.'), 'review summary retained');
  assert.ok(failed.includes('Add a checkable acceptance criterion to task two.'), 'blocking finding retained');
  assert.ok(failed.includes('A maintainer opens voting.'), 'discussion next line retained');
  assert.ok(!failed.includes('Sign in to vote when this poll opens.'), 'maintainer is not told to sign in');

  scenario({ status: 'DISCUSSION', publication: publication('REVIEWED'), viewer: MAINTAINER, canMaintain: true });
  const passed = await render();
  assert.ok(passed.includes('>Open voting<'), 'Open voting control with a passed provider review');
  // The maintainer link list (short, in the publication box) precedes the action; the full plan follows the body.
  assertOrder(passed, ['Your vote', 'id="decision-title"', MAINTAINER_TASK_LINK, '>Open voting<', SHORT_BODY, PLAN_HEADING, PLAN_FIRST_TASK], 'open voting sits before the long content');
});

test('a long maintainer task list closes into a native Tasks disclosure after the action controls', async () => {
  const eight = publication('REVIEWED', providerPassedReview, 8);
  scenario({ status: 'DISCUSSION', publication: eight, viewer: MAINTAINER, canMaintain: true });
  const html = await render();
  assertSkeleton(html, 'long list maintainer');
  assert.ok(html.includes(`${TASKS_SUMMARY}8</span></summary>`), 'one-word Tasks summary with the count');
  assert.equal(count(html, '<details class="td-details mt-3">'), 1, 'one disclosure');
  assert.ok(!/<details class="td-details mt-3" open/.test(html), 'disclosure starts closed');
  for (let index = 1; index <= 8; index += 1) {
    assert.ok(html.includes(`href="/p/demo/tasks/task-${index}"`), `link to task ${index} retained`);
    assert.ok(html.includes(taskTitle(index - 1)), `title of task ${index} retained`);
  }
  assertOrder(html, ['Linked task publication', '>Open voting<', TASKS_SUMMARY, MAINTAINER_TASK_LINK, SHORT_BODY, PLAN_HEADING, PLAN_FIRST_TASK, '8. Frozen task 8'], 'actions precede the disclosure; the full plan still follows the body');
  assert.ok(html.indexOf(MAINTAINER_TASK_LINK) > html.indexOf('>Open voting<'), 'no task links sit between the status and the action');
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
  assertOrder(six, ['Linked task publication', MAINTAINER_TASK_LINK, 'href="/p/demo/tasks/task-6"', '>Open voting<'], 'short list keeps its place');
});

/* Voting order and guards ---------------------------------------------------- */

test('long VOTING plan: anonymous sign-in guidance sits before the body; no ballot form', async () => {
  scenario({ status: 'VOTING', publication: publication('REVIEWED'), body: LONG_BODY });
  const html = await render();
  assertSkeleton(html, 'voting anonymous');
  assert.ok(html.includes('Sign in to vote.'), 'anonymous guidance retained');
  assertOrder(html, ['href="#poll-title"', '>Ballot<', 'href="#discuss-title"', 'Sign in to vote.', 'id="decision-title"', 'A maintainer records the decision.', '<h3>Why</h3>', BODY_END, PLAN_HEADING, PLAN_FIRST_TASK, 'id="poll-title"', 'id="discuss-title"'], 'voting order');
  assert.ok(!html.includes('<form') && !html.includes('name="option"'), 'no ballot for anonymous');
  assert.ok(!html.includes('Record the decision'), 'no decision control for anonymous');
  assert.ok(html.includes('No ballots yet.'), 'running result retained');
  assert.ok(html.includes(BODY_END), 'long body retained in full');
});

test('long VOTING plan for an eligible member: standing first, existing ballot form and jump link retained', async () => {
  scenario({ status: 'VOTING', publication: publication('REVIEWED'), body: LONG_BODY, viewer: MEMBER, currentViewerWeight: 1 });
  const html = await render();
  assertSkeleton(html, 'voting member');
  assert.ok(html.includes('Choose an option and cast your ballot.'), 'can-vote standing');
  assert.ok(html.includes('Go to the ballot') && html.includes('href="#poll-title"'), 'existing jump link retained');
  assert.equal(count(html, 'name="option"'), 2, 'one radio per option in the single ballot form');
  assert.equal(count(html, '<form'), 1, 'exactly one form: the ballot');
  assert.ok(html.includes('Cast ballot'), 'ballot submit retained');
  assertOrder(html, ['Choose an option and cast your ballot.', 'id="decision-title"', BODY_END, 'id="poll-title"', 'name="option"'], 'ballot form stays with the options after the body');
  assert.ok(!html.includes('Record the decision'), 'member sees no maintainer control');
});

test('short discussion poll without a plan: no anchors, standing and decision still lead', async () => {
  scenario({ status: 'DISCUSSION' });
  const html = await render();
  assertSkeleton(html, 'discussion anonymous');
  assert.ok(!html.includes('aria-label="On this page"'), 'no anchors for short content');
  assert.ok(html.includes('Sign in to vote when this poll opens.'), 'before-phase guidance');
  assertOrder(html, ['Sign in to vote when this poll opens.', 'id="decision-title"', 'A maintainer opens voting.', SHORT_BODY, 'id="poll-title"'], 'discussion order');
  assert.ok(!html.includes('<form'), 'no form for anonymous');
});
