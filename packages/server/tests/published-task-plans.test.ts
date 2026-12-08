import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { PgApp } from '../src/pg/app.js';
import { listProjectTaskPage as fileTaskPage } from '../src/task-list-page.js';
import { listProjectTaskPage as pgTaskPage } from '../src/pg/task-list-page.js';
import type { TaskPublicationReviewAdapter } from '../src/task-publication-review.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = { title: 'Published plan task', goal: 'Explain work', body: 'Exact instructions', acceptanceCriteria: ['Clear'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };
// Local provider-shaped transcript for ordinary readback fixtures; no provider runs.
const reviewer: TaskPublicationReviewAdapter = { mode: 'responses', async review(request) {
  return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1, summary: 'Fixture review', limitations: ['No actual provider called'], findings: [], evidence: { kind: 'provider', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
} };
async function plan(app: TestApp, projectId: string, title: string, state: 'pending' | 'reviewed' | 'published' | 'rejected', v2 = true) {
  const task = await app.createTask('owner', projectId, { ...fields, title });
  await preparePublicationReadFixture(app, { id: projectId }, [task]);
  const poll = await app.createProposal('owner', projectId, title, `Saved poll ${title}`);
  let publication;
  if (v2) {
    const draft = await app.saveTaskPublicationDraft('owner', projectId, { proposalId: poll.id, expectedRevision: null, plan: { optionKey: 'yes', waves: [{ name: `${title} wave`, taskIds: [task.id] }], unassignedTaskIds: [], dependencies: [] } });
    publication = await app.submitTaskPublicationDraft('owner', projectId, { proposalId: poll.id, expectedDraftRevision: draft.revision });
  } else publication = await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: [task.id] });
  if (state !== 'pending') await app.reviewTaskPublication('owner', publication.id);
  if (state === 'published' || state === 'rejected') { await app.openVote('owner', poll.id); await app.decideProposal('owner', poll.id, state === 'published', 'yes'); }
  return { publication, task };
}

describe('ordinary published task plan listing', () => {
  it('pages separate immutable plans in stable order, excludes unapproved/fixture states, and keeps task-page waves consistent', async () => {
    const app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'planowner@local.test', username: 'planowner', displayName: 'Owner', password: 'password123' });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    const projectInput = (slug: string) => ({ name: slug, slug, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC' as const, kind: 'OPEN_SOURCE' as const });
    const project = await app.createSeedProject('owner', projectInput('published-plans'));
    const other = await app.createSeedProject('owner', projectInput('other-plans'));
    expect(await app.listPublishedTaskPlans(project.slug, null)).toEqual({ plans: [], nextCursor: null, reset: false });
    const a = await plan(app, project.id, 'Foundation', 'published');
    const b = await plan(app, project.id, 'Release', 'published');
    const old = await plan(app, project.id, 'Old plan', 'published', false);
    await plan(app, project.id, 'Pending', 'pending');
    await plan(app, project.id, 'Reviewed only', 'reviewed');
    await plan(app, project.id, 'Rejected', 'rejected');
    const fake = await plan(app, project.id, 'Synthetic inconsistent published marker', 'reviewed');
    await plan(app, other.id, 'Other project', 'published');
    const expected = [a.publication.id, b.publication.id, old.publication.id].sort((a, b) => Buffer.compare(Buffer.from(b), Buffer.from(a)));
    if (app instanceof MultiplayerApp) {
      for (const item of app.db.taskPublications) if (expected.includes(item.id)) item.publishedAt = 1000;
      const row = app.db.taskPublications.find((item) => item.id === fake.publication.id)!;
      row.status = 'PUBLISHED'; row.publishedAt = 1001;
      if (row.review.status !== 'PASSED') throw new Error('Expected fixture pass'); row.review = { ...row.review, evidence: { ...row.review.evidence, kind: 'fixture' } as typeof row.review.evidence };
    } else {
      await ownerTestPool()!.query('UPDATE task_publications SET published_at = 1000 WHERE id = ANY($1::text[])', [expected]);
      await ownerTestPool()!.query("UPDATE task_publications SET status = 'PUBLISHED', published_at = 1001, review = jsonb_set(review, '{evidence,kind}', '\"fixture\"'::jsonb) WHERE id = $1", [fake.publication.id]);
    }
    const first = await app.listPublishedTaskPlans(project.slug, null, { limit: 2 });
    expect(first.plans.map((item) => item.id)).toEqual(expected.slice(0, 2));
    expect(first.nextCursor).not.toBeNull();
    const second = await app.listPublishedTaskPlans(project.slug, null, { limit: 2, cursor: first.nextCursor! });
    expect(second.plans.map((item) => item.id)).toEqual(expected.slice(2)); expect(second.nextCursor).toBeNull();
    expect(first.reset).toBe(false); expect(second.reset).toBe(false);
    for (const item of [...first.plans, ...second.plans]) {
      expect(item.status).toBe('PUBLISHED');
      expect(item.request).toEqual((await app.getTaskPublication(project.slug, item.id, null)).request);
    }
    expect((await app.listPublishedTaskPlans(project.slug, 'owner', { limit: 25 })).plans.map((item) => item.id)).toEqual(expected);
    const invalid = await app.listPublishedTaskPlans(project.slug, null, { cursor: 'broken', limit: 2 });
    expect(invalid.reset).toBe(true); expect(invalid.plans).toEqual(first.plans);
    const foreign = await app.listPublishedTaskPlans(other.slug, null, { cursor: first.nextCursor!, limit: 2 });
    expect(foreign.reset).toBe(true); expect(foreign.plans).toHaveLength(1);
    expect((await app.listPublishedTaskPlans(project.slug, null, { limit: 1 })).plans).toHaveLength(1);
    const page = app instanceof MultiplayerApp
      ? await fileTaskPage(app, project.slug, null, { pageSize: 100 })
      : await pgTaskPage({ pool: (app as PgApp).pool, servicePool: (app as PgApp).servicePool, adapters: app.adapters }, project.slug, null, { pageSize: 100 });
    expect(page.tasks.find((task) => task.id === a.task.id)?.publication?.wave).toEqual((await app.getScopedTaskView(project.slug, a.task.id, null)).task.publication?.wave);
    expect(page.tasks.find((task) => task.id === a.task.id)?.publication?.wave?.name).toBe('Foundation wave');
    expect(page.tasks.find((task) => task.id === old.task.id)?.publication?.wave).toBeNull();
  });
});
