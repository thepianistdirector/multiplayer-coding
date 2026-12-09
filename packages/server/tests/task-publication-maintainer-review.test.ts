import { describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import type { MaintainerReviewBrief } from '../src/task-publication-maintainer-review.js';
import type { TaskPublicationReviewAdapter } from '../src/task-publication-review.js';
import { getTaskPublicationSummary, registerDraftTask, requirePublicationReadyForVote } from '../src/task-publications.js';
import { prepareTaskPlanningFixture } from './helpers/task-planning-fixture.js';

const fields: TaskRevisionFields = {
  title: 'Draft help text',
  goal: 'Explain joining clearly',
  body: 'Write only the agreed help section.',
  acceptanceCriteria: ['Joining is explained'],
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

async function fixture() {
  const app = new MultiplayerApp();
  for (const id of ['owner', 'other'])
    await app.createSeedUser({ id, email: `${id}@local.test`, username: `mr${id}`, displayName: id, password: 'password123' });
  const project = await app.createSeedProject('owner', {
    name: 'Self review fixture',
    slug: 'self-review-fixture',
    tagline: 'Ordinary fixture',
    descriptionMarkdown: 'Local fixture',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  await app.joinCommunity('other', project.id);
  app.db.projectMembers.find((row) => row.projectId === project.id && row.userId === 'other')!.role = 'MAINTAINER';
  const first = await app.createTask('owner', project.id, fields);
  const second = await app.createTask('owner', project.id, { ...fields, title: 'Review help text' });
  await prepareTaskPlanningFixture(app, project, [first, second]);
  registerDraftTask(app.db, first);
  registerDraftTask(app.db, second);
  const poll = await app.createProposal('owner', project.id, 'Choose help wording', 'Discuss the proposed help change.');
  const optionKey = app.db.proposalOptions.find((option) => option.proposalId === poll.id)!.key;
  const publication = await app.submitTaskPublication('owner', project.id, {
    proposalId: poll.id,
    optionKey,
    taskIds: [first.id, second.id],
    dependencies: [{ taskId: second.id, dependsOnTaskIds: [first.id] }],
  });
  return { app, project, poll, publication, first, second };
}

function output(brief: MaintainerReviewBrief, verdict: 'PASSED' | 'CHANGES_REQUESTED' = 'PASSED') {
  return {
    requestId: brief.request.requestId,
    snapshotHash: brief.request.snapshotHash,
    scope: brief.request.scope,
    verdict,
    reviewedTaskIds: brief.request.snapshot.tasks.map((task) => task.taskId),
    summary: 'The plan text is clear and testable.',
    limitations: ['Textual review only; no code was run.'],
    findings:
      verdict === 'PASSED'
        ? []
        : [{ taskId: brief.request.snapshot.tasks[0]!.taskId, category: 'acceptance', severity: 'blocking', detail: 'Name the page.' }],
  };
}

/** A paid reviewer that must never run once the maintainer's verdict is saved. */
const paidReviewer: TaskPublicationReviewAdapter = {
  mode: 'responses',
  async review() {
    throw new Error('the paid reviewer ran over a final self-review');
  },
};

describe("plan review by the submitting maintainer's own agent", () => {
  it('hands the agent the fixed brief and records a passing verdict as a self-review that opens voting', async () => {
    const { app, project, poll, publication, first } = await fixture();
    const brief = await app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    expect(brief.instructions).toContain('Assess only the supplied text');
    expect(brief.request.snapshotHash).toBe(publication.request.snapshotHash);
    expect(brief.outputSchema.required).toContain('reviewedTaskIds');
    const reviewed = await app.submitMaintainerReview('owner', project.slug, publication.id, { model: ' claude-opus-5-5 ', output: output(brief) });
    expect(reviewed.status).toBe('REVIEWED');
    expect(reviewed.review).toMatchObject({ status: 'PASSED', evidence: { kind: 'maintainer_agent', model: 'claude-opus-5-5', reportedBy: 'owner' } });
    expect(reviewed.reviewAttempt).toBeNull();
    await expect(requirePublicationReadyForVote(app, poll)).resolves.toBeUndefined();
    expect(getTaskPublicationSummary(app.db, app.db.tasks.find((task) => task.id === first.id)!).reviewEvidenceKind).toBe('maintainer_agent');
  });

  it('accepts only the maintainer who submitted the plan, in the project named by the slug', async () => {
    const { app, project, publication } = await fixture();
    await expect(app.getMaintainerReviewBrief('other', project.slug, publication.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const brief = await app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    await expect(app.submitMaintainerReview('other', project.slug, publication.id, { model: 'm', output: output(brief) })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const elsewhere = await app.createSeedProject('owner', { name: 'Elsewhere', slug: 'elsewhere', tagline: 't', descriptionMarkdown: 'd', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    await expect(app.getMaintainerReviewBrief('owner', elsewhere.slug, publication.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(app.db.taskPublications.find((row) => row.id === publication.id)!.review.status).toBe('PENDING');
  });

  it('rejects output bound to another request, without limitations, or with a verdict that contradicts its findings', async () => {
    const { app, project, publication } = await fixture();
    const brief = await app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    const bad = [
      { ...output(brief), requestId: 'another-request' },
      { ...output(brief), limitations: [] },
      { ...output(brief), reviewedTaskIds: [...output(brief).reviewedTaskIds].reverse() },
      { ...output(brief, 'CHANGES_REQUESTED'), verdict: 'PASSED' },
      { ...output(brief), evidence: { kind: 'provider' } },
    ];
    for (const candidate of bad)
      await expect(app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: candidate })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.submitMaintainerReview('owner', project.slug, publication.id, { model: '', output: output(brief) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(app.db.taskPublications.find((row) => row.id === publication.id)!.review.status).toBe('PENDING');
  });

  it('keeps a saved verdict final: no second verdict, and a paid review never replaces it', async () => {
    const { app, project, publication } = await fixture();
    const brief = await app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    const saved = await app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: output(brief, 'CHANGES_REQUESTED') });
    expect(saved).toMatchObject({ status: 'SUBMITTED', review: { status: 'CHANGES_REQUESTED' } });
    expect((await app.listTaskReviewMessages('owner')).items).toMatchObject([{ publicationId: publication.id, selfReview: true, fixture: false }]);
    await expect(app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: output(brief) })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.getMaintainerReviewBrief('owner', project.slug, publication.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    app.adapters.taskPublicationReview = paidReviewer;
    expect((await app.reviewTaskPublication('owner', publication.id)).review).toEqual(saved.review);
    expect(app.db.taskPublications.find((row) => row.id === publication.id)!.review).toEqual(saved.review);
  });

  it('waits for a running paid attempt and refuses a record whose snapshot no longer matches its hash', async () => {
    const { app, project, publication } = await fixture();
    const stored = app.db.taskPublications.find((row) => row.id === publication.id)!;
    const binding = { requestId: stored.request.requestId, snapshotHash: stored.request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const };
    stored.review = { ...binding, status: 'RUNNING', startedAt: Date.now() };
    stored.reviewAttempt = { id: 'tpra_live', startedAt: Date.now(), retryAfter: Date.now() + 60_000 };
    await expect(app.getMaintainerReviewBrief('owner', project.slug, publication.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    stored.review = { ...binding, status: 'FAILED', reason: 'timeout' };
    stored.reviewAttempt = null;
    const brief = await app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    const tampered = structuredClone(stored.request);
    (tampered.snapshot.tasks[0]!.fields as { title: string }).title = 'Changed after hashing';
    stored.request = tampered;
    await expect(app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: output(brief) })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(stored.review.status).toBe('FAILED');
  });

  it('leaves the plan unreviewed and its poll closed when the durable write fails', async () => {
    const { app, project, poll, publication } = await fixture();
    const brief = await app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    registerTaskPublicationPersistence(app, async () => {
      throw new Error('disk full');
    });
    await expect(app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: output(brief) })).rejects.toThrow('disk full');
    expect(app.db.taskPublications.find((row) => row.id === publication.id)!.review.status).toBe('PENDING');
    await expect(requirePublicationReadyForVote(app, poll)).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });
});
