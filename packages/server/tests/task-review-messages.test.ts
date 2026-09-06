import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import type { TaskPublication } from '../src/task-publication-types.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const fields = { title: 'LOCAL task message fixture', goal: 'Explain joining', body: 'Write help copy.', acceptanceCriteria: ['Joining is explained'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none' as const, secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };

describe('ordinary task review messages', () => {
  let app: TestApp;
  let projectId: string;
  let verdict: 'FAILED' | 'CHANGES_REQUESTED';
  let publication: TaskPublication;
  async function createPlan(title = 'Saved poll title', complete = true) {
    const task = await app.createTask('owner', projectId, fields);
    if (complete) await preparePublicationReadFixture(app, { id: projectId }, [task]);
    const poll = await app.createProposal('owner', projectId, title, 'Saved poll content');
    const key = (await app.getScopedProposalView('review-messages', poll.id, 'owner')).options[0]!.key;
    return app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: key, taskIds: [task.id] });
  }
  async function modify(changes: { review?: TaskPublication['review']; reviewAttempt?: TaskPublication['reviewAttempt']; status?: TaskPublication['status'] }) {
    if (app instanceof MultiplayerApp) Object.assign(app.db.taskPublications.find(p => p.id === publication.id)!, changes);
    else for (const [key, value] of Object.entries(changes)) {
      const column = { review: 'review', reviewAttempt: 'review_attempt', status: 'status' }[key]!;
      await ownerTestPool()!.query(`UPDATE task_publications SET ${column}=$2${key === 'status' ? '' : '::jsonb'} WHERE id=$1`, [publication.id, key === 'status' ? value : JSON.stringify(value)]);
    }
  }
  beforeEach(async () => {
    verdict = 'FAILED';
    const adapters = defaultAdapters();
    adapters.taskPublicationReview = { mode: 'responses', async review(request) {
      const binding = { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const };
      if (verdict === 'FAILED') return { ...binding, status: 'FAILED', reason: 'timeout' };
      return { ...binding, status: 'CHANGES_REQUESTED', startedAt: 1, summary: 'Specify the help copy destination.', limitations: ['LOCAL synthetic fixture, no provider call.'], findings: Array.from({ length: 4 }, (_, i) => ({ taskId: request.snapshot.tasks[0]!.taskId, severity: 'blocking' as const, category: 'scope' as const, detail: `Saved finding ${i + 1}` })), evidence: { kind: 'fixture', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
    } };
    app = await createTestApp({ adapters });
    for (const id of ['owner', 'other']) await app.createSeedUser({ id, email: `${id}@review-messages.test`, username: `msg_${id}`, displayName: id, password: 'password123' });
    projectId = (await app.createSeedProject('owner', { name: 'LOCAL review messages', slug: 'review-messages', tagline: 'Test fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' })).id;
    await app.joinCommunity('other', projectId);
    if (app instanceof MultiplayerApp) app.db.projectMembers.find(m => m.projectId === projectId && m.userId === 'other')!.role = 'MAINTAINER';
    else await ownerTestPool()!.query("UPDATE project_members SET role='MAINTAINER' WHERE project_id=$1 AND user_id='other'", [projectId]);
    publication = await createPlan();
  });
  it('reads durable technical failure, exact plan link and real attempt time without inventing a content verdict or inbox write', async () => {
    const before = await app.queryInbox('owner');
    const saved = await app.reviewTaskPublication('owner', publication.id);
    const page = await app.listTaskReviewMessages('owner');
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ publicationId: publication.id, attemptId: saved.reviewAttempt!.id, status: 'FAILED', failureReason: 'timeout', timestamp: saved.reviewAttempt!.startedAt, timestampLabel: 'Review started', planTitle: 'Saved poll title', targetUrl: `/p/review-messages/proposals/${publication.proposalId}/tasks` });
    expect(page.items[0]!.summary).toContain('timed out');
    expect(page.items[0]!.nextStep).toContain('not a verdict');
    expect(await app.queryInbox('owner')).toEqual(before);
    expect(await app.listTaskReviewMessages('other')).toEqual({ items: [], nextCursor: null });
    expect((await app.getTaskPublication('review-messages', publication.id, 'owner')).review).toEqual(saved.review);
  });
  it('shows actual changes and bounded findings with fixture provenance, retaining older version messages', async () => {
    verdict = 'CHANGES_REQUESTED';
    await app.reviewTaskPublication('owner', publication.id);
    const second = await createPlan('Corrected version draft');
    expect((await app.listTaskReviewMessages('owner')).items).toHaveLength(1);
    await app.reviewTaskPublication('owner', second.id);
    const page = await app.listTaskReviewMessages('owner');
    expect(page.items).toHaveLength(2);
    expect(page.items.find(row => row.publicationId === publication.id)).toMatchObject({ status: 'CHANGES_REQUESTED', summary: 'Specify the help copy destination.', fixture: true, findingCount: 4, findings: [expect.objectContaining({ detail: 'Saved finding 1' }), expect.objectContaining({ detail: 'Saved finding 2' }), expect.objectContaining({ detail: 'Saved finding 3' })] });
  });
  it('retains deterministic V3 incomplete-requirements feedback instead of presenting only adapter findings', async () => {
    verdict = 'CHANGES_REQUESTED';
    const incomplete = await createPlan('Intentionally incomplete V3 plan', false);
    const reviewed = await app.reviewTaskPublication('owner', incomplete.id);
    expect(reviewed.request.snapshot.schemaVersion).toBe(3);
    const row = (await app.listTaskReviewMessages('owner')).items.find(item => item.publicationId === incomplete.id)!;
    expect(row.status).toBe('CHANGES_REQUESTED');
    expect(row.findingCount).toBe(5);
    expect(row.findings).toHaveLength(3);
    expect(row.summary).toContain('complete task requirements and confirmed source references');
    expect(reviewed.review.status).toBe('CHANGES_REQUESTED');
  });
  it('removes failed attempt on ordinary retry and uses a new identity for the next terminal result', async () => {
    expect((await app.listTaskReviewMessages('owner')).items).toEqual([]);
    await app.reviewTaskPublication('owner', publication.id);
    const previous = (await app.listTaskReviewMessages('owner')).items[0]!.id;
    const adapter = app.adapters.taskPublicationReview!;
    app.adapters.taskPublicationReview = { mode: 'disabled', async review() { throw new Error('disabled must not run'); } };
    await app.reviewTaskPublication('owner', publication.id, 'FAILED');
    expect((await app.listTaskReviewMessages('owner')).items).toEqual([]);
    app.adapters.taskPublicationReview = adapter;
    await app.reviewTaskPublication('owner', publication.id);
    expect((await app.listTaskReviewMessages('owner')).items[0]!.id).not.toBe(previous);
  });
  it('never exposes a late replaced attempt and shows only the newer durable result', async () => {
    let at = 100;
    app.adapters.taskPublicationReviewRecovery = { timeoutMs: 10, graceMs: 0, now: () => at };
    const originalAdapter = app.adapters.taskPublicationReview!;
    let finish!: () => void;
    let entered!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const held = new Promise<void>(resolve => { finish = resolve; });
    app.adapters.taskPublicationReview = { mode: 'responses', async review(request) { entered(); await held; return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'FAILED', reason: 'network' }; } };
    const first = app.reviewTaskPublication('owner', publication.id);
    await ready;
    expect((await app.listTaskReviewMessages('owner')).items).toEqual([]);
    at = 111; app.adapters.taskPublicationReview = originalAdapter;
    await app.reviewTaskPublication('owner', publication.id);
    const current = await app.listTaskReviewMessages('owner');
    const rejected = expect(first).rejects.toMatchObject({ code: 'CONFLICT' });
    finish(); await rejected;
    expect(await app.listTaskReviewMessages('owner')).toEqual(current);
    expect(current.items).toHaveLength(1);
    expect(current.items[0]!.failureReason).toBe('timeout');
  });
  it('paginates bounded current records without duplicate or skipped publication IDs and rejects invalid input', async () => {
    await app.reviewTaskPublication('owner', publication.id);
    for (let i = 0; i < 2; i++) await app.reviewTaskPublication('owner', (await createPlan(`Plan ${i}`)).id);
    const ids: string[] = []; let cursor: string | undefined;
    do { const page = await app.listTaskReviewMessages('owner', { limit: 1, ...(cursor ? { cursor } : {}) }); expect(page.items).toHaveLength(1); ids.push(page.items[0]!.publicationId); cursor = page.nextCursor ?? undefined; } while (cursor);
    expect(new Set(ids).size).toBe(3);
    await expect(app.listTaskReviewMessages('owner', { limit: 26 })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.listTaskReviewMessages('owner', { cursor: 'broken' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('uses submission timestamp for an older result without attempt metadata, and excludes unbound and running results', async () => {
    const saved = await app.reviewTaskPublication('owner', publication.id);
    await modify({ reviewAttempt: null });
    expect((await app.listTaskReviewMessages('owner')).items[0]).toMatchObject({ attemptId: null, timestampLabel: 'Submitted', timestamp: publication.createdAt });
    if (app instanceof MultiplayerApp) {
      await modify({ review: { ...saved.review, snapshotHash: 'f'.repeat(64) } });
      expect((await app.listTaskReviewMessages('owner')).items).toEqual([]);
    } else {
      // Existing persisted binding constraint rejects this malformed fixture before it can be read.
      await expect(modify({ review: { ...saved.review, snapshotHash: 'f'.repeat(64) } })).rejects.toMatchObject({ code: '23514' });
    }
    await modify({ review: { requestId: saved.request.requestId, snapshotHash: saved.request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'RUNNING', startedAt: 1 } });
    expect((await app.listTaskReviewMessages('owner')).items).toEqual([]);
  });
  it('removes results when the submitter no longer has existing task authoring capability', async () => {
    await app.reviewTaskPublication('owner', publication.id);
    if (app instanceof MultiplayerApp) app.db.projectMembers.find(m => m.projectId === projectId && m.userId === 'owner')!.role = 'MEMBER';
    else await ownerTestPool()!.query("UPDATE project_members SET role='MEMBER' WHERE project_id=$1 AND user_id='owner'", [projectId]);
    expect((await app.listTaskReviewMessages('owner')).items).toEqual([]);
  });
  it('excludes projects no longer public without changing their saved terminal result', async () => {
    const saved = await app.reviewTaskPublication('owner', publication.id);
    if (app instanceof MultiplayerApp) app.db.projects.find(p => p.id === projectId)!.visibility = 'PRIVATE';
    else await ownerTestPool()!.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [projectId]);
    expect((await app.listTaskReviewMessages('owner')).items).toEqual([]);
    expect((await app.getTaskPublication('review-messages', publication.id, 'owner')).review).toEqual(saved.review);
  });
  it.skipIf(process.env.TEST_PG === '1')('survives ordinary file save/reload without creating notification records', async () => {
    if (!(app instanceof MultiplayerApp)) return;
    await app.reviewTaskPublication('owner', publication.id);
    const before = await app.listTaskReviewMessages('owner');
    const dir = await mkdtemp(path.join(tmpdir(), 'task-review-messages-'));
    try { const file = path.join(dir, 'app.json'); await persistDatabase(app.db, file); const reloaded = new MultiplayerApp(await loadDatabase(file)); expect(await reloaded.listTaskReviewMessages('owner')).toEqual(before); expect(reloaded.db.notifications).toEqual(app.db.notifications); } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
