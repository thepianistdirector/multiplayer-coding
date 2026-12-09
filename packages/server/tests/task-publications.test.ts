import { prepareTaskPlanningFixture } from './helpers/task-planning-fixture.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { createFileBackedApp, loadDatabase, persistDatabase } from '../src/persist.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import {
  buildPublicationSnapshot,
  decideTaskPublication,
  getTaskPublication,
  getTaskPublicationSummary,
  legacyTaskPublicationEntries,
  publicationStore,
  registerDraftTask,
  requireEditablePublicationProposal,
  requireEditableTaskPublication,
  requirePublicationReadyForVote,
  reviewTaskPublication,
  submitTaskPublication,
} from '../src/task-publications.js';
import type {
  TaskPublicationReviewAdapter,
  TaskPublicationReviewRequest,
  TaskPublicationReviewResult,
} from '../src/task-publication-review.js';

const fields: TaskRevisionFields = {
  title: 'Draft help text',
  goal: 'Explain joining clearly',
  body: 'Write only the agreed help section.',
  acceptanceCriteria: ['Joining is explained', 'Text fits mobile'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['apps/web/help'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'draft_pull_request',
};

/** A provider-shaped transcript fixture exercises persistence only; it is not an actual review. */
function reviewFixture(
  request: TaskPublicationReviewRequest,
  kind: 'provider' | 'fixture' = 'fixture',
): TaskPublicationReviewResult {
  return {
    requestId: request.requestId,
    snapshotHash: request.snapshotHash,
    scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
    status: 'PASSED',
    startedAt: 100,
    summary: 'Synthetic lifecycle transcript fixture.',
    limitations: ['No actual provider was called.'],
    findings: [],
    evidence: {
      kind,
      responseId: 'fixture-response',
      requestedModel: 'fixture-model',
      model: 'fixture-model',
      providerCreatedAtSeconds: 1,
      receivedAt: 200,
      usage: null,
    },
  };
}

function reviewer(kind: 'provider' | 'fixture' = 'fixture'): TaskPublicationReviewAdapter {
  return {
    mode: 'responses',
    async review(request, options) {
      await options?.onRunning?.({
        requestId: request.requestId,
        snapshotHash: request.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
        status: 'RUNNING',
        startedAt: 100,
      });
      return reviewFixture(request, kind);
    },
  };
}

async function fixture() {
  const app = new MultiplayerApp();
  await app.createSeedUser({
    id: 'owner',
    email: 'publication-owner@local.test',
    username: 'pubowner',
    displayName: 'Publication Owner',
    password: 'password123',
  });
  await app.createSeedUser({
    id: 'member',
    email: 'publication-member@local.test',
    username: 'pubmember',
    displayName: 'Publication Member',
    password: 'password123',
  });
  const project = await app.createSeedProject('owner', {
    name: 'Publication fixture',
    slug: 'publication-fixture',
    tagline: 'Ordinary fixture',
    descriptionMarkdown: 'Local fixture',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  await app.joinCommunity('member', project.id);
  const first = await app.createTask('owner', project.id, fields);
  const second = await app.createTask('owner', project.id, {
    ...fields,
    title: 'Review help text',
  });
  await prepareTaskPlanningFixture(app, project, [first, second]);
  registerDraftTask(app.db, first);
  registerDraftTask(app.db, second);
  const poll = await app.createProposal(
    'owner',
    project.id,
    'Choose help wording',
    'Discuss the proposed help change.',
  );
  const input = {
    proposalId: poll.id,
    optionKey: app.db.proposalOptions.find((option) => option.proposalId === poll.id)!.key,
    taskIds: [first.id, second.id],
    dependencies: [{ taskId: second.id, dependsOnTaskIds: [first.id] }],
  };
  return { app, project, first, second, poll, input };
}

describe('ordinary task publication lifecycle', () => {
  it('requeues only the expected failed review and preserves newer terminal or running state', async () => {
    const { app, project, input } = await fixture();
    const submitted = await app.submitTaskPublication('owner', project.id, input);
    const stored = app.db.taskPublications.find((item) => item.id === submitted.id)!;
    const binding = { requestId: submitted.request.requestId, snapshotHash: submitted.request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const };
    stored.review = { ...binding, status: 'FAILED', reason: 'network' };
    expect((await app.reviewTaskPublication('owner', submitted.id, 'FAILED')).review.status).toBe('PENDING');
    const reviewed = reviewFixture(stored.request, 'provider');
    if (reviewed.status !== 'PASSED') throw new Error('Expected terminal test fixture');
    const changed = { ...reviewed, status: 'CHANGES_REQUESTED' as const };
    stored.review = changed;
    await expect(app.reviewTaskPublication('owner', submitted.id, 'FAILED')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(stored.review).toBe(changed);
    stored.review = { ...binding, status: 'RUNNING', startedAt: 1 };
    await expect(app.reviewTaskPublication('owner', submitted.id, 'FAILED')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(stored.review.status).toBe('RUNNING');
  });

  it('returns the bound publication marker in a readable reviewed poll', async () => {
    const { app, project, poll, input } = await fixture();
    const publication = await app.submitTaskPublication('owner', project.id, input);
    app.adapters.taskPublicationReview = reviewer('provider');
    await app.reviewTaskPublication('owner', publication.id);
    expect((await app.getScopedProposalView(project.slug, poll.id, 'member')).publicationId).toBe(publication.id);
  });

  it('keeps new tasks out of member/public lists, details, overview and briefs while maintainers can author them', async () => {
    const { app, project, first } = await fixture();
    expect((await app.listProjectTasks(project.slug, 'member')).tasks).toEqual([]);
    expect((await app.listPublicProjectOverview(project.slug, null)).tasks).toEqual([]);
    await expect(app.getScopedTaskView(project.slug, first.id, 'member')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(app.getTaskWorkBrief(project.slug, first.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await app.listProjectTasks(project.slug, 'owner')).tasks).toHaveLength(2);
    requireEditableTaskPublication(app.db, first.id);
    await app.updateTask('owner', first.id, { ...fields, title: 'Edited draft' });
    expect((await app.getTaskWorkBrief(project.slug, first.id, 'owner')).markdown).toContain(
      'Edited draft',
    );
  });

  it('retains legacy visibility with an explicit unreviewed label', async () => {
    const { app, project, first } = await fixture();
    publicationStore(app.db).taskPublicationEntries = legacyTaskPublicationEntries(app.db.tasks);
    expect((await app.listProjectTasks(project.slug, null)).tasks).toHaveLength(2);
    expect(getTaskPublicationSummary(app.db, first).state).toBe('LEGACY_UNREVIEWED');
    expect((await app.getTaskWorkBrief(project.slug, first.id, null)).markdown).toContain(
      'no Tanduna prepublication review is recorded',
    );
  });

  it('freezes the selected alternative content, task order and dependencies and makes repeat submission idempotent', async () => {
    const { app, project, first, second, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    expect(await submitTaskPublication(app, 'owner', project.id, input)).toEqual(publication);
    const context = JSON.parse(publication.request.snapshot.approval.body) as {
      selectedOption: { key: string; label: string };
    };
    expect(context.selectedOption).toMatchObject({
      key: input.optionKey,
      label: app.db.proposalOptions[0]!.label,
    });
    expect(publication.request.snapshot.tasks.map((task) => task.taskId)).toEqual([
      first.id,
      second.id,
    ]);
    expect(publication.request.snapshot.tasks[1]!.dependsOnTaskIds).toEqual([first.id]);
    expect(() => requireEditableTaskPublication(app.db, first.id)).toThrow('immutable');
    expect(() => requireEditablePublicationProposal(app.db, input.proposalId)).toThrow('immutable');
    await expect(
      submitTaskPublication(app, 'owner', project.id, {
        ...input,
        taskIds: [...input.taskIds].reverse(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Returned record is detached from persistence.
    (publication.request.snapshot.tasks[0]!.fields as { title: string }).title =
      'Returned object edit';
    expect(
      (await getTaskPublication(app, project.slug, publication.id, 'owner')).request.snapshot
        .tasks[0]!.fields.title,
    ).toBe(fields.title);
  });

  it('keeps linked polls hidden and voting blocked when the reviewer is disabled or only fixture evidence passes', async () => {
    const { app, project, first, poll, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    expect((await reviewTaskPublication(app, 'owner', publication.id)).review.status).toBe(
      'PENDING',
    );
    expect((await app.listProjectProposals(project.slug, 'member')).proposals).toEqual([]);
    await expect(app.getScopedProposalView(project.slug, poll.id, 'member')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(requirePublicationReadyForVote(app, poll)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    Object.assign(app.adapters, { taskPublicationReview: reviewer('fixture') });
    expect((await reviewTaskPublication(app, 'owner', publication.id)).status).toBe('SUBMITTED');
    await expect(requirePublicationReadyForVote(app, poll)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await expect(app.getTaskWorkBrief(project.slug, first.id, 'member')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('publishes only after matching reviewed-option approval, with provider-shaped local transcript evidence', async () => {
    const { app, project, first, poll, input } = await fixture();
    const publication = await app.submitTaskPublication('owner', project.id, input);
    Object.assign(app.adapters, { taskPublicationReview: reviewer('provider') });
    const phases: string[] = [];
    registerTaskPublicationPersistence(app, async (snapshot) => {
      phases.push(publicationStore(snapshot).taskPublications[0]!.review.status);
    });
    await app.reviewTaskPublication('owner', publication.id);
    expect(phases).toEqual(['RUNNING', 'PASSED']);
    expect((await app.listProjectProposals(project.slug, 'member')).proposals).toHaveLength(1);
    expect((await app.listProjectTasks(project.slug, 'member')).tasks).toEqual([]);
    await requirePublicationReadyForVote(app, poll);
    await app.openVote('owner', poll.id);
    expect(() => decideTaskPublication(app, poll, true)).toThrow(`Approve option ${input.optionKey}, the poll option`);
    expect(() => decideTaskPublication(app, poll, true, 'unrelated')).toThrow(
      `Approve option ${input.optionKey}, the poll option`,
    );
    const decided = await app.decideProposal('owner', poll.id, true, input.optionKey);
    expect(decided.approvedOptionKey).toBe(input.optionKey);
    expect((await app.getScopedProposalView(project.slug, poll.id, 'member')).proposal.approvedOptionKey).toBe(input.optionKey);
    expect((await app.listProjectTasks(project.slug, 'member')).tasks).toHaveLength(2);
    const brief = await app.getTaskWorkBrief(project.slug, first.id, null);
    expect(brief.markdown).toContain(publication.request.snapshotHash);
    expect(brief.markdown).toContain('Published after a textual task-plan review');
    expect(() => requireEditableTaskPublication(app.db, first.id)).toThrow('immutable');
    await app.decideProposal('owner', poll.id, true, input.optionKey);
  });

  it('does not turn unrelated poll approval into task publication', async () => {
    const { app, project, first, poll } = await fixture();
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true);
    expect((await app.listProjectTasks(project.slug, 'member')).tasks).toEqual([]);
    expect(getTaskPublicationSummary(app.db, first).state).toBe('DRAFT');
  });

  it('rejects stale task content and option wording before approval without publishing', async () => {
    const { app, project, first, poll, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    Object.assign(app.adapters, { taskPublicationReview: reviewer('provider') });
    await reviewTaskPublication(app, 'owner', publication.id);
    await app.openVote('owner', poll.id);
    const savedModels = structuredClone(first.modelRequirement);
    first.modelRequirement = { allowed: [], note: 'A later unsaved requirement' };
    expect(() => decideTaskPublication(app, poll, true, input.optionKey)).toThrow('differs');
    first.modelRequirement = savedModels;
    app.db.proposalOptions[0]!.label += ' changed';
    expect(() => decideTaskPublication(app, poll, true, input.optionKey)).toThrow('differs');
    expect((await app.listProjectTasks(project.slug, null)).tasks).toEqual([]);
  });

  it('keeps rejected plans unpublished and refuses an already opened poll at submission', async () => {
    const { app, project, poll, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    Object.assign(app.adapters, { taskPublicationReview: reviewer('provider') });
    await reviewTaskPublication(app, 'owner', publication.id);
    await app.openVote('owner', poll.id);
    decideTaskPublication(app, poll, false);
    await app.decideProposal('owner', poll.id, false);
    expect((await app.listProjectTasks(project.slug, null)).tasks).toEqual([]);
    const another = await fixture();
    await another.app.openVote('owner', another.poll.id);
    await expect(
      submitTaskPublication(another.app, 'owner', another.project.id, another.input),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('persists immutable snapshot and pending state across file reload', async () => {
    const { app, project, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    const directory = await mkdtemp(path.join(tmpdir(), 'ordinary-publication-'));
    try {
      const file = path.join(directory, 'db.json');
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file));
      expect(await getTaskPublication(reloaded, project.slug, publication.id, 'owner')).toEqual(
        publication,
      );
      expect((await reloaded.listProjectTasks(project.slug, 'member')).tasks).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('does not retain a passing review if running persistence fails and can explicitly retry', async () => {
    const { app, project, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    Object.assign(app.adapters, { taskPublicationReview: reviewer('provider') });
    await expect(
      reviewTaskPublication(app, 'owner', publication.id, async () => {
        throw new Error('Fixture disk failure');
      }),
    ).rejects.toThrow('Fixture disk failure');
    expect(publicationStore(app.db).taskPublications[0]!.review.status).toBe('PENDING');
    expect((await reviewTaskPublication(app, 'owner', publication.id)).status).toBe('REVIEWED');
  });

  it('binds the frozen full option instead of only its key', async () => {
    const { app, project, poll, input } = await fixture();
    const before = buildPublicationSnapshot(
      project.id,
      poll,
      app.db.proposalOptions,
      app.db.tasks,
      input,
    );
    app.db.proposalOptions[0]!.explanation += ' A different alternative.';
    const after = buildPublicationSnapshot(
      project.id,
      poll,
      app.db.proposalOptions,
      app.db.tasks,
      input,
    );
    expect(before.approval.body).not.toEqual(after.approval.body);
  });

  it('retries only after timeout plus grace and rejects a late first completion without opening its poll', async () => {
    const { app, project, poll, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    let at = 1_000;
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    const paused: TaskPublicationReviewAdapter = {
      mode: 'responses',
      async review(request, options) {
        await options?.onRunning?.({
          requestId: request.requestId,
          snapshotHash: request.snapshotHash,
          scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
          status: 'RUNNING',
          startedAt: at,
        });
        enter();
        await delayed;
        return reviewFixture(request, 'provider');
      },
    };
    Object.assign(app.adapters, {
      taskPublicationReview: paused,
      taskPublicationReviewRecovery: { timeoutMs: 100, graceMs: 25, now: () => at },
    });
    const older = reviewTaskPublication(app, 'owner', publication.id).then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    );
    await entered;
    const first = await getTaskPublication(app, project.slug, publication.id, 'owner');
    expect(first.reviewAttempt).toMatchObject({ startedAt: 1_000, retryAfter: 1_125 });
    try {
      at = 1_124;
      await expect(reviewTaskPublication(app, 'owner', publication.id)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      Object.assign(app.adapters, { taskPublicationReview: reviewer('fixture') });
      at = 1_125;
      const newer = await reviewTaskPublication(app, 'owner', publication.id);
      expect(newer.reviewAttempt!.id).not.toBe(first.reviewAttempt!.id);
      expect(newer.request).toEqual(publication.request);
      expect(newer.status).toBe('SUBMITTED');
      release();
      expect((await older).error).toMatchObject({ code: 'CONFLICT' });
      const saved = await getTaskPublication(app, project.slug, publication.id, 'owner');
      expect(saved.reviewAttempt).toEqual(newer.reviewAttempt);
      expect(saved.review).toMatchObject({ status: 'PASSED', evidence: { kind: 'fixture' } });
      await expect(requirePublicationReadyForVote(app, poll)).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });
      expect((await app.listProjectTasks(project.slug, null)).tasks).toEqual([]);
    } finally {
      release();
      await older;
    }
  });

  it('recovers a persisted interrupted attempt after reload while preserving the frozen snapshot', async () => {
    const { app, project, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    const record = publicationStore(app.db).taskPublications[0]!;
    record.reviewAttempt = {
      id: 'interrupted-fixture-attempt',
      startedAt: 1_000,
      retryAfter: 1_125,
    };
    record.review = {
      requestId: record.request.requestId,
      snapshotHash: record.request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
      status: 'RUNNING',
      startedAt: 1_000,
    };
    const directory = await mkdtemp(path.join(tmpdir(), 'ordinary-review-recovery-'));
    try {
      const file = path.join(directory, 'db.json');
      await persistDatabase(app.db, file);
      const recovered = new MultiplayerApp(await loadDatabase(file));
      Object.assign(recovered.adapters, {
        taskPublicationReview: reviewer('fixture'),
        taskPublicationReviewRecovery: { timeoutMs: 100, graceMs: 25, now: () => 1_125 },
      });
      const result = await reviewTaskPublication(recovered, 'owner', publication.id, (snapshot) =>
        persistDatabase(snapshot, file),
      );
      expect(result.reviewAttempt!.id).not.toBe('interrupted-fixture-attempt');
      const persisted = new MultiplayerApp(await loadDatabase(file));
      const saved = await getTaskPublication(persisted, project.slug, publication.id, 'owner');
      expect(saved.request).toEqual(publication.request);
      expect(saved.reviewAttempt).toEqual(result.reviewAttempt);
      expect(saved.review.status).toBe('PASSED');
      expect(saved.status).toBe('SUBMITTED');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('keeps disabled recovery pending and invalidates the interrupted attempt identity', async () => {
    const { app, project, input } = await fixture();
    const publication = await submitTaskPublication(app, 'owner', project.id, input);
    const record = publicationStore(app.db).taskPublications[0]!;
    record.reviewAttempt = { id: 'interrupted-fixture-attempt', startedAt: 100, retryAfter: 125 };
    record.review = {
      requestId: record.request.requestId,
      snapshotHash: record.request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
      status: 'RUNNING',
      startedAt: 100,
    };
    Object.assign(app.adapters, { taskPublicationReviewRecovery: { now: () => 125 } });
    const result = await reviewTaskPublication(app, 'owner', publication.id);
    expect(result.review).toMatchObject({ status: 'PENDING', reason: 'disabled' });
    expect(result.reviewAttempt).toBeNull();
    expect(result.request).toEqual(publication.request);
  });
});

it('ordinary review reproduction keeps publication unavailable until terminal evidence persists', async () => {
  // Explicit synthetic provider-shaped transcript; no actual review/provider was called.
  const { app, project, poll, input } = await fixture();
  const publication = await app.submitTaskPublication('owner', project.id, input);
  Object.assign(app.adapters, { taskPublicationReview: reviewer('provider') });
  registerTaskPublicationPersistence(app, async (snapshot) => {
    const staged = publicationStore(snapshot).taskPublications[0]!;
    if (staged.review.status === 'PASSED') {
      expect(publicationStore(app.db).taskPublications[0]!.review.status).toBe('RUNNING');
      await expect(app.openVote('owner', poll.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
      await expect(
        app.decideProposal('owner', poll.id, true, input.optionKey),
      ).rejects.toMatchObject({ code: 'INVALID_STATE' });
      expect((await app.listProjectTasks(project.slug, 'member')).tasks).toHaveLength(0);
      expect((await app.listProjectProposals(project.slug, 'member')).proposals).toHaveLength(0);
      throw new Error('Terminal fixture persistence failed');
    }
  });
  await expect(app.reviewTaskPublication('owner', publication.id)).rejects.toThrow(
    'Terminal fixture persistence failed',
  );
  expect(publicationStore(app.db).taskPublications[0]!.status).toBe('SUBMITTED');
  expect(publicationStore(app.db).taskPublications[0]!.review.status).toBe('RUNNING');
  expect((await app.listProjectTasks(project.slug, 'member')).tasks).toHaveLength(0);
});

it('ordinary task publication lifecycle persists review phases through the normal file factory wrapper', async () => {
  const { app, project, poll, input } = await fixture();
  const publication = await app.submitTaskPublication('owner', project.id, input);
  const directory = await mkdtemp(path.join(tmpdir(), 'ordinary-publication-factory-'));
  try {
    const file = path.join(directory, 'db.json');
    await persistDatabase(app.db, file);
    const loaded = await createFileBackedApp(file);
    Object.assign(loaded.adapters, { taskPublicationReview: reviewer('provider') });
    const result = await loaded.reviewTaskPublication('owner', publication.id);
    expect(result.status).toBe('REVIEWED');
    const saved = publicationStore(await loadDatabase(file)).taskPublications[0]!;
    expect(saved.review).toEqual(result.review);
    expect(saved.reviewAttempt).toEqual(result.reviewAttempt);
    expect(saved.request).toEqual(publication.request);
    await loaded.openVote('owner', poll.id);
    await loaded.decideProposal('owner', poll.id, true, input.optionKey);
    expect((await loaded.listProjectTasks(project.slug, 'member')).tasks).toHaveLength(2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
