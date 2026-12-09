import type { PublishedTaskPlanHeader, PublishedTaskPlanTaskPage, TaskPlanningRequirements, TaskPlanningSourceEvidence, TaskPublication } from '@multiplayer/server';

/*
 * Fixtures for the bounded page consumer tests. Whole frozen publications are
 * built here and sliced into backend task pages by `pageOf`, which follows the
 * file backend's rules: absolute one-based positions, the display projection
 * (hash, summary, limitations, field-picked findings) and references for the
 * page's dependency ids plus the finding ids, in frozen order. Every field the
 * consumer must not show carries a sentinel.
 */

export const UNUSED = 'SENTINEL_UNUSED_';
export const UNUSED_NUMBER = 4242424242424;

type Snapshot = TaskPublication['request']['snapshot'];
type Fields = Snapshot['tasks'][number]['fields'];
type Review = TaskPublication['review'];
type V1Task = Extract<Snapshot, { schemaVersion: 1 }>['tasks'][number];
type V2Task = Extract<Snapshot, { schemaVersion: 2 }>['tasks'][number];
type PageTask = PublishedTaskPlanTaskPage['tasks'][number]['task'];

export function fieldsFor(title: string, overrides: Partial<Fields> = {}): Fields {
  return {
    title,
    goal: `Goal of ${title} stated once.`,
    body: `Instructions for ${title} in plain steps.`,
    acceptanceCriteria: [`Criterion for ${title} is observable.`],
    repositoryId: 'repo-frozen',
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

export function v1Task(taskId: string, title: string, dependsOnTaskIds: string[] = [], overrides: Partial<Fields> = {}): V1Task {
  return {
    taskId,
    revisionId: `${UNUSED}REVISION_ID_${taskId}`,
    revision: 2,
    fields: fieldsFor(title, overrides),
    modelRequirement: { allowed: [{ provider: 'anthropic', model: 'claude-fable-5-1', minEffort: 'high' }], note: `Model note for ${title}.` },
    dependsOnTaskIds,
  };
}

export const planningRequirements: TaskPlanningRequirements = {
  schemaVersion: 1,
  repository: { connectionId: 'conn-planning', baseBranch: 'main', baseSha: 'fedcba9876543210fedcba9876543210fedcba98' },
  models: {
    recommended: { provider: 'anthropic', model: 'claude-fable-5-1', effort: 'high' },
    fallback: null,
    allowed: [{ provider: 'anthropic', model: 'claude-fable-5-1', effort: 'high' }],
  },
  deliverable: { kind: 'pull_request', description: 'One reviewed pull request.' },
  verification: {
    automated: { commands: ['pnpm test published-task-plan-page'], notApplicableReason: null },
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

export const planningSourceEvidence: TaskPlanningSourceEvidence = {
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

export function passed(summary: string, findings: { taskId: string | null; severity: 'blocking' | 'advisory'; detail: string }[], limitations: string[]): Review {
  return {
    requestId: `${UNUSED}REQUEST_ID`,
    snapshotHash: 'hash-set-by-publication',
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    status: 'PASSED',
    startedAt: UNUSED_NUMBER,
    summary,
    limitations,
    findings: findings.map((finding) => ({ ...finding, category: 'clarity' as const })),
    evidence: {
      kind: 'provider',
      responseId: `${UNUSED}RESPONSE_ID`,
      requestedModel: `${UNUSED}REQUESTED_MODEL`,
      model: `${UNUSED}OBSERVED_MODEL`,
      providerCreatedAtSeconds: UNUSED_NUMBER,
      receivedAt: UNUSED_NUMBER,
      usage: null,
    },
  };
}

export function publication(id: string, snapshot: Snapshot, review: Review, snapshotHash: string): TaskPublication {
  return {
    id,
    projectId: `${UNUSED}PROJECT_ID`,
    proposalId: `prp_${id}`,
    optionKey: `option-${id.replace(/^tpub_/, '')}`,
    status: 'PUBLISHED',
    request: { requestId: `${UNUSED}REQUEST_ID`, snapshotHash, snapshot },
    review: { ...review, snapshotHash },
    reviewAttempt: null,
    createdBy: `${UNUSED}CREATED_BY`,
    createdAt: UNUSED_NUMBER,
    publishedAt: UNUSED_NUMBER,
  };
}

export function approval(title: string) {
  return { proposalId: `${UNUSED}APPROVAL_PROPOSAL_ID`, proposalRevision: 1, optionKey: null, title, body: `${UNUSED}APPROVAL_BODY` };
}

/** The header the backend lists: exactly the fields `publicationHeader` picks. */
export function headerOf(item: TaskPublication): PublishedTaskPlanHeader {
  const snapshot = item.request.snapshot;
  const counts = (total: number) => ({ total, done: 0, active: 0, blocked: 0, cancelled: 0 });
  return {
    id: item.id,
    projectId: item.projectId,
    proposalId: item.proposalId,
    optionKey: item.optionKey,
    publishedAt: item.publishedAt ?? 0,
    title: snapshot.approval.title,
    schemaVersion: snapshot.schemaVersion,
    taskCount: snapshot.tasks.length,
    progress: counts(snapshot.tasks.length),
    unassignedProgress: counts(snapshot.tasks.filter(task => !('waveId' in task) || task.waveId === null).length),
    waves: snapshot.schemaVersion === 1 ? [] : snapshot.waves.map((wave) => ({ id: wave.id, name: wave.name, progress: counts(snapshot.tasks.filter(task => 'waveId' in task && task.waveId === wave.id).length) })),
  };
}

/** One task page as the file backend returns it, from a whole publication. */
export function pageOf(item: TaskPublication, start: number, size: number, reset = false): PublishedTaskPlanTaskPage {
  const plan = headerOf(item);
  const all: readonly PageTask[] = item.request.snapshot.tasks;
  const tasks = all.slice(start, start + size).map((task, index) => ({ position: start + index + 1, task }));
  const review = item.review;
  if (review.status !== 'PASSED') throw new Error('fixture must be a passed review');
  const display = {
    snapshotHash: item.request.snapshotHash,
    review: {
      summary: review.summary,
      limitations: [...review.limitations],
      findings: review.findings.map(({ taskId, severity, detail }) => ({ taskId, severity, detail })),
    },
  };
  const wanted = new Set([
    ...tasks.flatMap(({ task }) => task.dependsOnTaskIds),
    ...display.review.findings.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
  ]);
  const references = all.flatMap((task, index) => (wanted.has(task.taskId) ? [{ taskId: task.taskId, title: task.fields.title, position: index + 1 }] : []));
  const end = start + tasks.length;
  return { plan, display, references, tasks, currentTasks: tasks.map(({ task }) => ({ taskId: task.taskId, status: 'BACKLOG' as const, editedTitle: null, movedTo: null })), page: { size, nextCursor: end < all.length ? `${item.id}:${end}` : null, reset } };
}

export const small = publication(
  'tpub_small',
  {
    schemaVersion: 3,
    projectId: `${UNUSED}SNAPSHOT_PROJECT_ID`,
    approval: approval('Small plan'),
    waves: [
      { id: 'wave-a', name: 'Planning wave' },
      { id: 'wave-b', name: 'Delivery wave' },
    ],
    tasks: [
      { ...v1Task('small-1', 'Small first task'), waveId: 'wave-a', planningRequirements, planningSourceEvidence },
      { ...v1Task('small-2', 'Small second task', ['small-1']), waveId: 'wave-b', planningRequirements: null, planningSourceEvidence: null },
      { ...v1Task('small-3', 'Small third task', ['small-2', 'small-1'], { expectedArtifactType: null, repositoryId: null, baseSha: null }), waveId: null, planningRequirements: null, planningSourceEvidence: null },
    ],
  },
  passed('Plan text is clear enough to publish.', [{ taskId: 'small-2', severity: 'advisory', detail: 'Name the exact command output expected.' }, { taskId: null, severity: 'advisory', detail: 'Consider naming the release branch.' }], ['Textual screening only.']),
  'hash-small',
);

export const legacy = publication(
  'tpub_legacy',
  {
    schemaVersion: 1,
    projectId: `${UNUSED}SNAPSHOT_PROJECT_ID`,
    approval: approval('Legacy plan'),
    tasks: [v1Task('legacy-1', 'Legacy first task'), v1Task('legacy-2', 'Legacy second task', ['legacy-1'])],
  },
  passed('Legacy review summary.', [{ taskId: 'legacy-2', severity: 'blocking', detail: 'Add a checkable acceptance criterion.' }], ['This review reads text only.']),
  'hash-legacy',
);

export const waved = publication(
  'tpub_waved',
  {
    schemaVersion: 2,
    projectId: `${UNUSED}SNAPSHOT_PROJECT_ID`,
    approval: approval('Waved plan'),
    waves: [
      { id: 'wave-a', name: 'Foundations' },
      { id: 'wave-b', name: 'Follow through' },
    ],
    tasks: [
      { ...v1Task('waved-1', 'Wave one task'), waveId: 'wave-a' },
      { ...v1Task('waved-2', 'Wave two task', ['waved-1']), waveId: 'wave-b' },
      { ...v1Task('waved-3', 'Unassigned wave task'), waveId: null },
    ],
  },
  passed('Waved review summary.', [], ['Textual screening only.']),
  'hash-waved',
);

/**
 * A large chained version 2 plan: task n depends on task n-1, in four equal
 * waves, so every later page starts with an off-page prerequisite. One task
 * carries an 80-paragraph CRLF body and the review summary exceeds 30 KB.
 */
export function chained(id: string, count: number, longBodyAt: number): TaskPublication {
  const waves = [0, 1, 2, 3].map((index) => ({ id: `${id}-wave-${index}`, name: `Quarter ${index + 1}` }));
  const tasks: V2Task[] = [];
  for (let index = 0; index < count; index += 1) {
    const taskId = `${id}-task-${index + 1}`;
    const body =
      index + 1 === longBodyAt
        ? Array.from({ length: 80 }, (_, paragraph) => `Paragraph ${paragraph + 1} of the frozen instructions, token body${paragraph + 1}x.`).join('\r\n\r\n')
        : `Instructions for task ${index + 1} in plain steps.`;
    tasks.push({
      ...v1Task(taskId, `Frozen title ${index + 1}`, index === 0 ? [] : [`${id}-task-${index}`], { body }),
      waveId: waves[Math.floor((index * 4) / count)]?.id ?? null,
    });
  }
  const summary = Array.from({ length: 2_000 }, (_, index) => `summarytoken${index}`).join(' ');
  return publication(
    id,
    { schemaVersion: 2, projectId: `${UNUSED}SNAPSHOT_PROJECT_ID`, approval: approval(`Chained ${count}`), waves, tasks },
    passed(summary, [{ taskId: `${id}-task-${count}`, severity: 'advisory', detail: 'Last task finding.' }], ['Textual screening only.']),
    `hash-${id}`,
  );
}

export const thousand = chained('tpub_1000', 1000, 999);
export const twoHundred = chained('tpub_200', 200, 200);

/** Extract exact task records while accounting for nested native disclosures. */
export function frozenRecords(html: string): { summary: string; body: string }[] {
  const records: { summary: string; body: string }[] = [];
  let depth = 0;
  let capture: { start: number; depth: number } | null = null;
  for (const tag of html.matchAll(/<\/?details\b[^>]*>/g)) {
    const index = tag.index;
    if (tag[0].startsWith('</')) {
      if (capture && capture.depth === depth) {
        const record = html.slice(capture.start, index);
        const endSummary = record.indexOf('</summary>');
        const startSummary = record.indexOf('>', record.indexOf('<summary')) + 1;
        if (startSummary <= 0 || endSummary < 0) throw new Error('Task summary missing');
        records.push({ summary: record.slice(startSummary, endSummary), body: record.slice(endSummary + '</summary>'.length) });
        capture = null;
      }
      depth -= 1;
    } else {
      depth += 1;
      if (tag[0] === '<details class="td-box min-w-0">') capture = { start: index + tag[0].length, depth };
    }
  }
  return records;
}
