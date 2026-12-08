import { afterAll, beforeAll, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TaskPlanningRequirements, TaskPlanningSourceEvidence, TaskPublication } from '@multiplayer/server';
import { taskPlanDisplay, taskPlanDisplayReview, type TaskPlanDisplay } from '../lib/task-plan-display';
import { TaskPublicationPlan } from '../components/tanduna/TaskPublicationPlan';
import { modelName } from '../components/tanduna/TaskModel';
import { TaskPublicationPlanView } from '../components/tanduna/TaskPublicationPlanView';

/*
 * Boundary proof for the frozen plan client view. Every backend field the view
 * does not render is filled with a distinctive sentinel; the tests then inspect
 * the props the server wrapper actually hands to the client component and the
 * HTML it renders, and require that no sentinel crosses while every displayed
 * value does, for version 1, 2 and 3 snapshots and both review outcomes.
 */

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const UNUSED = 'SENTINEL_UNUSED_';
const UNUSED_NUMBER = 4242424242424;
const UNUSED_NUMBER_TEXT = String(UNUSED_NUMBER);

type Snapshot = TaskPublication['request']['snapshot'];
type Fields = Snapshot['tasks'][number]['fields'];
type ModelRequirement = Snapshot['tasks'][number]['modelRequirement'];
type Review = TaskPublication['review'];

interface TaskSeed {
  taskId: string;
  title: string;
  dependsOnTaskIds?: string[];
  modelRequirement?: ModelRequirement;
  fields?: Partial<Fields>;
}

function fieldsFor(title: string, overrides: Partial<Fields> = {}): Fields {
  return {
    title,
    goal: `Goal of ${title} stated once.`,
    body: `Instructions for ${title} in plain steps.`,
    acceptanceCriteria: [`Criterion for ${title} is observable.`],
    repositoryId: `repo-${title.toLowerCase().replaceAll(' ', '-')}`,
    baseSha: '0123456789abcdef0123456789abcdef01234567',
    allowedPaths: ['src/'],
    prohibitedPaths: ['secrets/'],
    requiredCommands: ['npm test'],
    networkPolicy: 'restricted',
    secretScope: ['none required'],
    maxExecutionPermissions: ['read workspace'],
    expectedArtifactType: 'pull_request',
    ...overrides,
  };
}

function baseTask(seed: TaskSeed) {
  return {
    taskId: seed.taskId,
    revisionId: `${UNUSED}REVISION_ID_${seed.taskId}`,
    revision: 3,
    fields: fieldsFor(seed.title, seed.fields),
    modelRequirement:
      seed.modelRequirement === undefined
        ? { allowed: [{ provider: 'anthropic', model: 'claude-fable-5-1', minEffort: 'high' as const }], note: `Model note for ${seed.title}.` }
        : seed.modelRequirement,
    dependsOnTaskIds: seed.dependsOnTaskIds ?? [],
  };
}

function approval() {
  return {
    proposalId: `${UNUSED}APPROVAL_PROPOSAL_ID`,
    proposalRevision: 7,
    optionKey: `${UNUSED}APPROVAL_OPTION_KEY`,
    title: `${UNUSED}APPROVAL_TITLE`,
    body: `${UNUSED}APPROVAL_BODY`,
  };
}

function codexPassed(requestId: string, snapshotHash: string): Review {
  return {
    requestId,
    snapshotHash,
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    status: 'PASSED',
    startedAt: UNUSED_NUMBER,
    summary: 'Plan text is clear enough to publish.',
    limitations: ['Textual screening only.', 'No code was executed.'],
    findings: [{ taskId: 'wave-task-2', category: 'clarity', severity: 'advisory', detail: 'Name the exact command output expected.' }],
    evidence: {
      kind: 'provider',
      source: 'codex_cli',
      reviewer: 'TANDUNA_CODEX_PROCESS',
      requestedModel: `${UNUSED}REQUESTED_MODEL`,
      requestedEffort: 'low',
      requestedServiceTier: 'default',
      observedModel: null,
      runId: `${UNUSED}RUN_ID`,
      cliVersion: `${UNUSED}CLI_VERSION`,
      startedAt: UNUSED_NUMBER,
      receivedAt: UNUSED_NUMBER,
      startupNotices: [`${UNUSED}STARTUP_NOTICE`],
      outputText: `${UNUSED}OUTPUT_TEXT`,
      outputSha256: `${UNUSED}OUTPUT_SHA256`,
      usage: { inputTokens: UNUSED_NUMBER, cachedInputTokens: UNUSED_NUMBER, outputTokens: UNUSED_NUMBER },
    },
  };
}

function responsesChangesRequested(requestId: string, snapshotHash: string): Review {
  return {
    requestId,
    snapshotHash,
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    status: 'CHANGES_REQUESTED',
    startedAt: UNUSED_NUMBER,
    summary: 'Correct the listed task before resubmitting.',
    limitations: ['This review reads text only.'],
    findings: [
      { taskId: 'legacy-task-2', category: 'acceptance', severity: 'blocking', detail: 'Add a checkable acceptance criterion.' },
      { taskId: null, category: 'scope', severity: 'advisory', detail: 'Consider naming the release branch.' },
    ],
    evidence: {
      kind: 'provider',
      responseId: `${UNUSED}RESPONSE_ID`,
      requestedModel: `${UNUSED}REQUESTED_MODEL`,
      model: `${UNUSED}OBSERVED_MODEL`,
      providerCreatedAtSeconds: UNUSED_NUMBER,
      receivedAt: UNUSED_NUMBER,
      usage: { inputTokens: UNUSED_NUMBER, outputTokens: UNUSED_NUMBER, totalTokens: UNUSED_NUMBER * 2 },
    },
  };
}

function publication(status: TaskPublication['status'], snapshot: Snapshot, review: (requestId: string, snapshotHash: string) => Review): TaskPublication {
  const snapshotHash = `hash-${snapshot.schemaVersion}-${status.toLowerCase()}`;
  return {
    id: `${UNUSED}PUBLICATION_ID`,
    projectId: `${UNUSED}PROJECT_ID`,
    proposalId: `${UNUSED}PROPOSAL_ID`,
    optionKey: `option-v${snapshot.schemaVersion}`,
    status,
    request: { requestId: `${UNUSED}REQUEST_ID`, snapshotHash, snapshot },
    review: review(`${UNUSED}REQUEST_ID`, snapshotHash),
    reviewAttempt: { id: `${UNUSED}ATTEMPT_ID`, startedAt: UNUSED_NUMBER, retryAfter: UNUSED_NUMBER },
    createdBy: `${UNUSED}CREATED_BY`,
    createdAt: UNUSED_NUMBER,
    publishedAt: status === 'PUBLISHED' ? UNUSED_NUMBER : null,
  };
}

const planningRequirements: TaskPlanningRequirements = {
  schemaVersion: 1,
  repository: { connectionId: 'conn-planning', baseBranch: 'main', baseSha: 'fedcba9876543210fedcba9876543210fedcba98' },
  models: {
    recommended: { provider: 'anthropic', model: 'claude-fable-5-1', effort: 'high' },
    fallback: { provider: 'openai', model: 'gpt-6-astra', effort: 'high' },
    allowed: [{ provider: 'anthropic', model: 'claude-fable-5-1', effort: 'high' }],
  },
  deliverable: { kind: 'pull_request', description: 'One reviewed pull request with the display projection.' },
  verification: {
    automated: { commands: ['pnpm test task-plan-display'], notApplicableReason: null },
    manual: { steps: ['Open the public roadmap anonymously.'], evidence: ['Screenshot of the plan section.'], notApplicableReason: null },
  },
  acceptanceWorkflow: ['Maintainer reviews the pull request.'],
  requiredSkills: [
    {
      name: 'Boundary review skill',
      repositoryUrl: 'https://example.test/skills/boundary',
      commitSha: '1111111111111111111111111111111111111111',
      path: 'skills/boundary.md',
      downloadUrl: 'https://example.test/skills/boundary/archive.tar.gz',
    },
  ],
};

const planningSourceEvidence: TaskPlanningSourceEvidence = {
  repository: {
    projectId: 'planning-evidence-project',
    connectionId: 'conn-planning',
    repositoryUrl: 'https://example.test/org/repo',
    visibility: 'public',
    baseBranch: 'main',
    baseSha: 'fedcba9876543210fedcba9876543210fedcba98',
    observedAt: 1_750_000_000_000,
  },
  skills: [
    {
      repositoryUrl: 'https://example.test/skills/boundary',
      commitSha: '1111111111111111111111111111111111111111',
      path: 'skills/boundary.md',
      downloadUrl: 'https://example.test/skills/boundary/archive.tar.gz',
      observedAt: 1_750_000_000_000,
    },
  ],
};

const v1 = publication(
  'PUBLISHED',
  {
    schemaVersion: 1,
    projectId: `${UNUSED}SNAPSHOT_PROJECT_ID`,
    approval: approval(),
    tasks: [
      baseTask({ taskId: 'legacy-task-1', title: 'Legacy first task', modelRequirement: null, fields: { expectedArtifactType: null, repositoryId: null, baseSha: null } }),
      baseTask({ taskId: 'legacy-task-2', title: 'Legacy second task', dependsOnTaskIds: ['legacy-task-1'] }),
    ],
  },
  responsesChangesRequested,
);

const v2 = publication(
  'REVIEWED',
  {
    schemaVersion: 2,
    projectId: `${UNUSED}SNAPSHOT_PROJECT_ID`,
    approval: approval(),
    waves: [
      { id: 'wave-a', name: 'Foundations' },
      { id: 'wave-b', name: 'Follow through' },
    ],
    tasks: [
      { ...baseTask({ taskId: 'wave-task-1', title: 'Wave one task' }), waveId: 'wave-a' },
      { ...baseTask({ taskId: 'wave-task-2', title: 'Wave two task', dependsOnTaskIds: ['wave-task-1'] }), waveId: 'wave-b' },
      { ...baseTask({ taskId: 'wave-task-3', title: 'Unassigned wave task' }), waveId: null },
    ],
  },
  codexPassed,
);

const v3 = publication(
  'PUBLISHED',
  {
    schemaVersion: 3,
    projectId: `${UNUSED}SNAPSHOT_PROJECT_ID`,
    approval: approval(),
    waves: [
      { id: 'wave-a', name: 'Planning wave' },
      { id: 'wave-b', name: 'Delivery wave' },
    ],
    tasks: [
      { ...baseTask({ taskId: 'planned-task-1', title: 'Planned first task' }), waveId: 'wave-a', planningRequirements, planningSourceEvidence },
      {
        ...baseTask({ taskId: 'planned-task-2', title: 'Planned second task', dependsOnTaskIds: ['planned-task-1'] }),
        waveId: 'wave-b',
        planningRequirements: null,
        planningSourceEvidence: null,
      },
    ],
  },
  codexPassed,
);

const fixtures = [
  { name: 'version 1, CHANGES_REQUESTED, published', publication: v1, projectSlug: 'demo' },
  { name: 'version 2, PASSED, reviewed', publication: v2, projectSlug: 'demo' },
  { name: 'version 3, PASSED, published', publication: v3, projectSlug: 'demo' },
] as const;

/** Published task brief links are built in the view from slug and task id, so they are checked in HTML only. */
function publishedLinks(item: TaskPublication, projectSlug: string): string[] {
  return item.status === 'PUBLISHED' ? item.request.snapshot.tasks.map((task) => `href="/projects/${projectSlug}/tasks/${task.taskId}"`) : [];
}

/** Text the reader must still see, per fixture: task fields, model text, waves, hash and review text. */
function displayedValues(item: TaskPublication): string[] {
  const snapshot = item.request.snapshot;
  // The internal poll option key is not reader text; the view names the approved option by its label.
  const values: string[] = [item.request.snapshotHash];
  for (const task of snapshot.tasks) {
    values.push(
      task.fields.title,
      task.fields.goal,
      task.fields.body,
      ...task.fields.acceptanceCriteria,
      ...task.fields.allowedPaths,
      ...task.fields.prohibitedPaths,
      ...task.fields.requiredCommands,
      task.fields.networkPolicy,
      ...task.fields.secretScope,
      ...task.fields.maxExecutionPermissions,
    );
    if (task.fields.repositoryId) values.push(task.fields.repositoryId);
    if (task.fields.baseSha) values.push(task.fields.baseSha);
    if (task.modelRequirement) {
      for (const option of task.modelRequirement.allowed) values.push(option.model);
      if (task.modelRequirement.note) values.push(task.modelRequirement.note);
    }
  }
  if (snapshot.schemaVersion !== 1) for (const wave of snapshot.waves) values.push(wave.name);
  if (snapshot.schemaVersion === 3) {
    for (const task of snapshot.tasks) {
      const r = task.planningRequirements;
      const e = task.planningSourceEvidence;
      if (r) {
        if (r.repository) values.push(r.repository.connectionId, r.repository.baseBranch, r.repository.baseSha);
        if (r.models) for (const option of r.models.allowed) values.push(option.model);
        if (r.deliverable) values.push(r.deliverable.description);
        if (r.verification) values.push(...r.verification.automated.commands, ...r.verification.manual.steps, ...r.verification.manual.evidence);
        values.push(...r.acceptanceWorkflow);
        for (const skill of r.requiredSkills) values.push(skill.name, skill.repositoryUrl, skill.commitSha, skill.path, skill.downloadUrl);
      }
      if (e?.repository) values.push(e.repository.repositoryUrl);
    }
  }
  if (item.review.status === 'PASSED' || item.review.status === 'CHANGES_REQUESTED') {
    values.push(item.review.summary, ...item.review.limitations, ...item.review.findings.map((finding) => finding.detail));
  }
  return values;
}

function wrapperElement(item: TaskPublication, projectSlug: string) {
  // Calling the server component directly yields the element it returns: the client view with its actual props.
  return TaskPublicationPlan({ publication: item, optionLabel: 'Option label', projectSlug });
}

function wrapperProps(item: TaskPublication, projectSlug: string): { plan: TaskPlanDisplay; optionLabel: string; projectSlug?: string } {
  const element = wrapperElement(item, projectSlug);
  assert.equal(element.type, TaskPublicationPlanView, 'the server wrapper must render the client view');
  const props: unknown = element.props;
  assert.ok(props !== null && typeof props === 'object', 'client props must be an object');
  assert.deepEqual(Object.keys(props as object).sort(), ['optionLabel', 'plan', 'projectSlug']);
  return props as { plan: TaskPlanDisplay; optionLabel: string; projectSlug?: string };
}

function ssrWrapper(item: TaskPublication, projectSlug?: string): string {
  const props = { publication: item, optionLabel: 'Option label', ...(projectSlug === undefined ? {} : { projectSlug }) };
  return renderToStaticMarkup(createElement(TaskPublicationPlan, props));
}

function ssrView(plan: TaskPlanDisplay, projectSlug?: string): string {
  const props = { plan, optionLabel: 'Option label', ...(projectSlug === undefined ? {} : { projectSlug }) };
  return renderToStaticMarkup(createElement(TaskPublicationPlanView, props));
}

function assertNoSentinel(serialized: string, where: string) {
  assert.ok(!serialized.includes(UNUSED), `${where} must not contain an unused backend field (found ${UNUSED})`);
  assert.ok(!serialized.includes(UNUSED_NUMBER_TEXT), `${where} must not contain an unused backend timestamp or count`);
}

test('the fixtures really carry every sentinel before projection', () => {
  for (const fixture of fixtures) {
    const raw = JSON.stringify(fixture.publication);
    for (const marker of ['PUBLICATION_ID', 'PROJECT_ID', 'PROPOSAL_ID', 'REQUEST_ID', 'ATTEMPT_ID', 'CREATED_BY', 'SNAPSHOT_PROJECT_ID', 'APPROVAL_TITLE', 'APPROVAL_BODY', 'REVISION_ID', 'REQUESTED_MODEL']) {
      assert.ok(raw.includes(`${UNUSED}${marker}`), `${fixture.name}: fixture lacks sentinel ${marker}`);
    }
    assert.ok(raw.includes(UNUSED_NUMBER_TEXT), `${fixture.name}: fixture lacks the numeric sentinel`);
  }
  assert.ok(JSON.stringify(v2).includes(`${UNUSED}OUTPUT_TEXT`), 'codex evidence sentinel present');
  assert.ok(JSON.stringify(v2).includes(`${UNUSED}STARTUP_NOTICE`), 'codex startup notice sentinel present');
  assert.ok(JSON.stringify(v1).includes(`${UNUSED}RESPONSE_ID`), 'responses evidence sentinel present');
});

test('server wrapper hands the client view only the display projection', () => {
  for (const fixture of fixtures) {
    const props = wrapperProps(fixture.publication, fixture.projectSlug);
    assert.equal(props.optionLabel, 'Option label');
    assert.equal(props.projectSlug, fixture.projectSlug);
    assert.deepEqual(props.plan, taskPlanDisplay(fixture.publication), `${fixture.name}: wrapper props equal the pure projection`);
    assertNoSentinel(JSON.stringify(props), `${fixture.name}: client props`);
    // Flight can only carry plain data; the projection must survive a JSON round trip unchanged.
    assert.deepEqual(JSON.parse(JSON.stringify(props.plan)), props.plan, `${fixture.name}: props are plain serializable data`);
  }
});

test('projection is closed: exactly the displayed keys per version and review outcome', () => {
  const plan1 = taskPlanDisplay(v1);
  const plan2 = taskPlanDisplay(v2);
  const plan3 = taskPlanDisplay(v3);
  for (const plan of [plan1, plan2, plan3]) {
    assert.deepEqual(Object.keys(plan).sort(), ['optionKey', 'request', 'review', 'status']);
    assert.deepEqual(Object.keys(plan.request).sort(), ['snapshot', 'snapshotHash']);
  }
  assert.deepEqual(Object.keys(plan1.request.snapshot).sort(), ['schemaVersion', 'tasks']);
  assert.deepEqual(Object.keys(plan2.request.snapshot).sort(), ['schemaVersion', 'tasks', 'waves']);
  assert.deepEqual(Object.keys(plan3.request.snapshot).sort(), ['schemaVersion', 'tasks', 'waves']);
  const fieldKeys = ['acceptanceCriteria', 'allowedPaths', 'baseSha', 'body', 'expectedArtifactType', 'goal', 'maxExecutionPermissions', 'networkPolicy', 'prohibitedPaths', 'repositoryId', 'requiredCommands', 'secretScope', 'title'];
  for (const task of plan1.request.snapshot.tasks) {
    assert.deepEqual(Object.keys(task).sort(), ['dependsOnTaskIds', 'fields', 'modelRequirement', 'revision', 'taskId']);
    assert.deepEqual(Object.keys(task.fields).sort(), fieldKeys);
  }
  for (const task of plan2.request.snapshot.tasks) {
    assert.deepEqual(Object.keys(task).sort(), ['dependsOnTaskIds', 'fields', 'modelRequirement', 'revision', 'taskId', 'waveId']);
  }
  for (const task of plan3.request.snapshot.tasks) {
    assert.deepEqual(Object.keys(task).sort(), ['dependsOnTaskIds', 'fields', 'modelRequirement', 'planningRequirements', 'planningSourceEvidence', 'revision', 'taskId', 'waveId']);
    if (task.modelRequirement) {
      assert.deepEqual(Object.keys(task.modelRequirement).sort(), ['allowed', 'note']);
      for (const option of task.modelRequirement.allowed) assert.deepEqual(Object.keys(option).sort(), ['minEffort', 'model', 'provider']);
    }
  }
  for (const wave of plan3.request.snapshot.waves) assert.deepEqual(Object.keys(wave).sort(), ['id', 'name']);
  // Both review outcomes keep status plus the three displayed text fields, and findings lose their unused category.
  for (const plan of [plan1, plan2, plan3]) {
    assert.deepEqual(Object.keys(plan.review).sort(), ['findings', 'limitations', 'selfReviewModel', 'status', 'summary']);
    assert.ok(plan.review.status === 'PASSED' || plan.review.status === 'CHANGES_REQUESTED');
    for (const finding of plan.review.findings) assert.deepEqual(Object.keys(finding).sort(), ['detail', 'severity', 'taskId']);
  }
  assert.equal(plan1.review.status, 'CHANGES_REQUESTED');
  assert.equal(plan2.review.status, 'PASSED');
  assert.equal(plan3.review.status, 'PASSED');
});

test('version 3 planning requirements and source evidence keep their exact values', () => {
  const snapshot = taskPlanDisplay(v3).request.snapshot;
  if (snapshot.schemaVersion !== 3) assert.fail('version 3 fixture must project to a version 3 display snapshot');
  const [first, second] = snapshot.tasks;
  assert.ok(first && second, 'both planned tasks project');
  assert.deepEqual(first.planningRequirements, planningRequirements);
  assert.deepEqual(first.planningSourceEvidence, planningSourceEvidence);
  assert.equal(second.planningRequirements, null);
  assert.equal(second.planningSourceEvidence, null);
  // Model requirements keep their saved values exactly.
  assert.deepEqual(first.modelRequirement, { allowed: [{ provider: 'anthropic', model: 'claude-fable-5-1', minEffort: 'high' }], note: 'Model note for Planned first task.' });
});

test('every displayed value survives into client props and SSR HTML while sentinels do not', () => {
  for (const fixture of fixtures) {
    const props = wrapperProps(fixture.publication, fixture.projectSlug);
    const serialized = JSON.stringify(props);
    const html = ssrWrapper(fixture.publication, fixture.projectSlug);
    assertNoSentinel(html, `${fixture.name}: SSR HTML`);
    for (const value of displayedValues(fixture.publication)) {
      assert.ok(serialized.includes(JSON.stringify(value).slice(1, -1)), `${fixture.name}: client props lost "${value}"`);
      assert.ok(html.includes(modelName({ model: value })), `${fixture.name}: SSR HTML lost "${value}"`);
    }
    for (const link of publishedLinks(fixture.publication, fixture.projectSlug)) {
      assert.ok(html.includes(link), `${fixture.name}: SSR HTML lost link ${link}`);
    }
  }
  // Fields rendered through a transform keep their meaning.
  const html3 = ssrWrapper(v3, 'demo');
  assert.ok(html3.includes('pull request'), 'expected artifact prints with the underscore replaced');
  assert.ok(html3.includes('Revision 3.'), 'task revision prints');
  assert.ok(html3.includes('Depends on: Planned first task.'), 'dependencies print by title');
  assert.ok(html3.includes('Planning requirements'), 'version 3 planning section prints');
  assert.ok(html3.includes('This matches the saved baseline.'), 'matching source observation prints');
  const html1 = ssrWrapper(v1, 'demo');
  assert.ok(html1.includes('Required change · Legacy second task: Add a checkable acceptance criterion.'), 'blocking finding prints with its task title');
  assert.ok(html1.includes('Suggestion: Consider naming the release branch.'), 'advisory finding without a task prints');
  assert.ok(html1.includes('Review summary: Correct the listed task before resubmitting.'), 'review summary prints');
  assert.ok(html1.includes('Not configured'), 'null repository and artifact print their placeholder');
  assert.ok(html1.includes('No model instructions saved.'), 'null model requirement prints its placeholder');
});

test('wrapper SSR equals the client view rendered from the projection, before and after a JSON round trip', () => {
  for (const fixture of fixtures) {
    const plan = taskPlanDisplay(fixture.publication);
    const fromWrapper = ssrWrapper(fixture.publication, fixture.projectSlug);
    assert.equal(fromWrapper, ssrView(plan, fixture.projectSlug), `${fixture.name}: wrapper and view HTML differ`);
    assert.equal(fromWrapper, ssrView(JSON.parse(JSON.stringify(plan)) as TaskPlanDisplay, fixture.projectSlug), `${fixture.name}: HTML differs after serialization`);
    assert.ok(fromWrapper.startsWith('<section class="td-group min-w-0 space-y-4 break-words" aria-labelledby="'), `${fixture.name}: section root and labelling preserved`);
  }
});

test('wave ordering, legacy grouping and published links are preserved', () => {
  const html1 = ssrWrapper(v1, 'demo');
  assert.ok(html1.includes('Unassigned — no wave was recorded.'), 'version 1 shows the legacy group label');
  assert.ok(html1.indexOf('1. Legacy first task') < html1.indexOf('2. Legacy second task'), 'version 1 keeps roadmap order');
  assert.ok(html1.includes('href="/projects/demo/tasks/legacy-task-1"'), 'published version 1 links task briefs');

  const html2 = ssrWrapper(v2, 'demo');
  const wave1 = html2.indexOf('Wave 1: Foundations');
  const wave2 = html2.indexOf('Wave 2: Follow through');
  const unassigned = html2.indexOf('>Unassigned<');
  assert.ok(wave1 >= 0 && wave2 > wave1 && unassigned > wave2, 'version 2 prints waves in order then the unassigned group');
  assert.ok(html2.indexOf('1. Wave one task') < html2.indexOf('2. Wave two task') && html2.indexOf('2. Wave two task') < html2.indexOf('3. Unassigned wave task'), 'version 2 keeps roadmap numbering');
  assert.ok(!html2.includes('/projects/demo/tasks/'), 'a reviewed but unpublished plan never links task briefs');

  const html3 = ssrWrapper(v3, 'demo');
  assert.ok(html3.indexOf('Wave 1: Planning wave') < html3.indexOf('Wave 2: Delivery wave'), 'version 3 prints waves in order');
  assert.ok(!html3.includes('>Unassigned<'), 'version 3 omits an empty unassigned group');
  assert.ok(html3.includes('href="/projects/demo/tasks/planned-task-2"'), 'published version 3 links task briefs');
  assert.ok(!ssrWrapper(v3).includes('/projects/'), 'no project slug means no task links');
});

test('reviews without an outcome carry only their status', () => {
  const binding = { requestId: `${UNUSED}REQUEST_ID`, snapshotHash: 'hash', scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const };
  assert.deepEqual(taskPlanDisplayReview({ ...binding, status: 'PENDING', reason: 'disabled' }), { status: 'PENDING' });
  assert.deepEqual(taskPlanDisplayReview({ ...binding, status: 'RUNNING', startedAt: UNUSED_NUMBER }), { status: 'RUNNING' });
  assert.deepEqual(taskPlanDisplayReview({ ...binding, status: 'FAILED', reason: 'timeout', httpStatus: 504 }), { status: 'FAILED' });
  const failed: TaskPublication = { ...v2, review: { ...binding, status: 'FAILED', reason: 'provider' } };
  const html = ssrWrapper(failed, 'demo');
  assert.ok(!html.includes('Review summary:'), 'no review text prints for a failed review');
  assert.ok(html.includes('Wave one task'), 'the plan still prints without a review outcome');
  assertNoSentinel(JSON.stringify(wrapperProps(failed, 'demo')), 'failed review client props');
});

test('projection copies rather than aliases backend arrays', () => {
  const plan = taskPlanDisplay(v2);
  const source = v2.request.snapshot.tasks[0];
  const projected = plan.request.snapshot.tasks[0];
  assert.ok(source && projected);
  assert.notEqual(projected.fields.allowedPaths, source.fields.allowedPaths);
  assert.notEqual(projected.dependsOnTaskIds, source.dependsOnTaskIds);
  assert.deepEqual(projected.fields.allowedPaths, source.fields.allowedPaths);
});
