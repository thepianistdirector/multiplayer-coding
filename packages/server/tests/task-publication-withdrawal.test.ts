import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { PgApp } from '../src/pg/app.js';
import { withActor } from '../src/pg/client.js';
import type { Project, Task } from '../src/models.js';
import { publicationStore } from '../src/task-publications.js';
import type { TaskPublicationReviewAdapter } from '../src/task-publication-review.js';
import type { TaskPublication } from '../src/task-publication-types.js';
import type { CorrectionReview } from '../src/task-publication-corrections.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
import { prepareTaskPlanningFixture } from './helpers/task-planning-fixture.js';

const fields: TaskRevisionFields = { title: 'Withdrawal task', goal: 'Explain the change', body: 'Write the copy.', acceptanceCriteria: ['Copy exists'], repositoryId: null, baseSha: null, allowedPaths: ['docs/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'draft_pull_request' };
const slug = 'withdrawal-fixture';
type Verdict = 'CHANGES_REQUESTED' | 'PASSED' | 'FAILED' | 'NONE';

/** Synthetic review transcripts for persistence tests; no provider is called. */
function reviewer(verdict: Exclude<Verdict, 'NONE'>): TaskPublicationReviewAdapter {
  return {
    mode: 'responses',
    async review(request) {
      if (verdict === 'FAILED') throw new Error('synthetic provider failure');
      const binding = { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const, startedAt: 1, limitations: ['Fixture only'] };
      return verdict === 'PASSED'
        ? { ...binding, status: 'PASSED' as const, summary: 'Synthetic pass.', findings: [], evidence: { kind: 'provider' as const, responseId: 'fixture', requestedModel: 'fixture-model', model: 'fixture-model', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } }
        : { ...binding, status: 'CHANGES_REQUESTED' as const, summary: 'Synthetic findings.', findings: [{ taskId: request.snapshot.tasks[0]!.taskId, category: 'acceptance', severity: 'blocking' as const, detail: 'Add a measurable result.' }], evidence: { kind: 'fixture' as const, responseId: 'fixture', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
    },
  };
}

describe('withdrawing a plan submission that cannot publish', () => {
  let app: TestApp, project: Project, other: Project;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member']) await app.createSeedUser({ id, email: `${id}@withdrawal.test`, username: `withdrawal_${id}`, displayName: id, password: 'password123' });
    project = await app.createSeedProject('owner', { name: 'LOCAL withdrawal fixture', slug, tagline: 'Local fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
    other = await app.createSeedProject('owner', { name: 'LOCAL other fixture', slug: 'withdrawal-other', tagline: 'Local fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
    await app.joinCommunity('member', project.id);
  });

  async function submit(verdict: Verdict) {
    const tasks = [await app.createTask('owner', project.id, fields), await app.createTask('owner', project.id, { ...fields, title: 'Second task' })];
    // Planning evidence is needed only to vote and publish; the fixture registers one connection per project.
    if (verdict === 'PASSED') await prepareTaskPlanningFixture(app, project, tasks, ownerTestPool());
    const poll = await app.createProposal('owner', project.id, 'Plan poll', 'Choose.', { options: [{ key: 'build', label: 'Build it', explanation: 'The plan.', estimatedTokens: null, risks: [] }, { key: 'wait', label: 'Wait', explanation: 'Context.', estimatedTokens: null, risks: [] }] });
    const input = { proposalId: poll.id, optionKey: 'build', taskIds: tasks.map((t) => t.id), dependencies: [{ taskId: tasks[1]!.id, dependsOnTaskIds: [tasks[0]!.id] }] };
    let publication = await app.submitTaskPublication('owner', project.id, input);
    if (verdict !== 'NONE') {
      app.adapters.taskPublicationReview = reviewer(verdict);
      try { publication = await app.reviewTaskPublication('owner', publication.id); }
      finally { delete app.adapters.taskPublicationReview; }
    }
    return { tasks, poll, input, publication };
  }
  const withdraw = (publication: TaskPublication, reason = 'Replaced by a corrected plan', actor = 'owner', projectSlug = slug) =>
    app.withdrawTaskPublication(actor, projectSlug, { publicationId: publication.id, reason });
  async function entriesVisible(publicationId: string): Promise<boolean[]> {
    if (app instanceof MultiplayerApp) return [];
    const rows = await ownerTestPool()!.query('SELECT poll_visible FROM task_publication_entries WHERE publication_id = $1', [publicationId]);
    return rows.rows.map((row: { poll_visible: unknown }) => Boolean(row.poll_visible));
  }

  it('closes a changes-requested submission, its poll and quests, replays by reason and keeps the correction path', async () => {
    const { tasks, poll, input, publication } = await submit('CHANGES_REQUESTED');
    expect(publication.review.status).toBe('CHANGES_REQUESTED');
    const withdrawn = await withdraw(publication, '  Replaced by a corrected plan  ');
    expect(withdrawn).toMatchObject({ status: 'WITHDRAWN', review: publication.review, withdrawn: { by: 'owner', reason: 'Replaced by a corrected plan' } });
    expect(typeof withdrawn.withdrawn!.at).toBe('number');
    expect((await app.getScopedProposalView(slug, poll.id, 'owner')).proposal.status).toBe('CANCELLED');
    for (const task of tasks) expect((await app.getScopedTask(slug, task.id, 'owner')).task.status).toBe('CANCELLED');
    expect((await entriesVisible(publication.id)).every((visible) => !visible)).toBe(true);
    expect(await withdraw(publication)).toEqual(withdrawn);
    await expect(withdraw(publication, 'Another reason')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await app.listTaskReviewMessages('owner')).items.map((item) => item.publicationId)).not.toContain(publication.id);
    await expect(app.submitTaskPublication('owner', project.id, input)).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringMatching(/corrected draft/) });
    await expect(app.openVote('owner', poll.id)).rejects.toThrow();
    const correction = await app.createTaskPublicationCorrectionDraft('owner', slug, { sourcePublicationId: publication.id, requestKey: 'after-withdrawal', title: 'Corrected plan', expected: { requestId: withdrawn.request.requestId, snapshotHash: withdrawn.request.snapshotHash, reviewAttemptId: withdrawn.reviewAttempt?.id ?? null, review: withdrawn.review as CorrectionReview } });
    expect(correction.created).toBe(true);
    expect(await app.getTaskPublication(slug, publication.id, 'owner')).toEqual(withdrawn);
  });

  it('closes a failed review and points the next submission to a new poll', async () => {
    const { poll, input, publication } = await submit('FAILED');
    expect(publication.review.status).toBe('FAILED');
    expect((await withdraw(publication)).status).toBe('WITHDRAWN');
    expect((await app.reviewTaskPublication('owner', publication.id, 'FAILED')).status).toBe('WITHDRAWN');
    await expect(app.submitTaskPublication('owner', project.id, input)).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringMatching(/new poll/) });
    expect((await app.getScopedProposalView(slug, poll.id, 'owner')).proposal.status).toBe('CANCELLED');
  });

  it('withdraws a rejected plan and hides it and its decided poll from members', async () => {
    const { poll, publication } = await submit('PASSED');
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, false);
    expect((await app.getTaskPublication(slug, publication.id, 'member')).status).toBe('REJECTED');
    await app.getScopedProposalView(slug, poll.id, 'member');
    expect((await withdraw(publication)).status).toBe('WITHDRAWN');
    expect((await app.getScopedProposalView(slug, poll.id, 'owner')).proposal.status).toBe('DECIDED_REJECTED');
    await expect(app.getTaskPublication(slug, publication.id, 'member')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.getTaskPublication(slug, publication.id, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.getScopedProposalView(slug, poll.id, 'member')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.decideProposal('owner', poll.id, false)).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('refuses plans that can still publish, other actors, other projects and invalid reasons', async () => {
    const pending = (await submit('NONE')).publication;
    await expect(withdraw(pending)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    const reviewed = await submit('PASSED');
    expect(reviewed.publication.status).toBe('REVIEWED');
    await expect(withdraw(reviewed.publication)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await app.openVote('owner', reviewed.poll.id);
    await app.decideProposal('owner', reviewed.poll.id, true, 'build');
    await expect(withdraw(reviewed.publication)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    const changes = (await submit('CHANGES_REQUESTED')).publication;
    await expect(withdraw(changes, 'Not mine', 'member')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(withdraw(changes, 'Wrong project', 'owner', other.slug)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    for (const reason of ['   ', 'x'.repeat(501)]) await expect(withdraw(changes, reason)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect((await app.getTaskPublication(slug, changes.id, 'owner')).status).toBe('SUBMITTED');
  });

  it.each(['foreign project', 'extra same-project', 'missing'] as const)('refuses a %s entry binding without changing the poll, quests or submission', async (kind) => {
    const { poll, tasks, publication } = await submit('CHANGES_REQUESTED');
    const bind = async (task: Task, bound: boolean) => {
      if (app instanceof MultiplayerApp) {
        const entry = publicationStore(app.db).taskPublicationEntries.find((item) => item.taskId === task.id)!;
        Object.assign(entry, bound ? { state: 'SUBMITTED', publicationId: publication.id } : { state: 'DRAFT', publicationId: null });
      } else if (bound) {
        await ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'SUBMITTED', publication_id = $2, proposal_id = $3 WHERE task_id = $1", [task.id, publication.id, poll.id]);
      } else {
        await ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'DRAFT', publication_id = NULL, proposal_id = NULL, poll_visible = true WHERE task_id = $1", [task.id]);
      }
    };
    if (kind === 'missing') await bind(tasks[1]!, false);
    else await bind(await app.createTask('owner', kind === 'foreign project' ? other.id : project.id, { ...fields, title: 'Unrelated task' }), true);
    await expect(withdraw(publication)).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringMatching(/inconsistent/) });
    expect((await app.getTaskPublication(slug, publication.id, 'owner')).status).toBe('SUBMITTED');
    expect((await app.getScopedProposalView(slug, poll.id, 'owner')).proposal.status).toBe('DISCUSSION');
    expect((await app.getScopedTask(slug, tasks[0]!.id, 'owner')).task.status).not.toBe('CANCELLED');
  });

  it.skipIf(process.env.TEST_PG !== '1')('lets only the guarded function withdraw, and keeps a withdrawn record and its entries final', async () => {
    if (!(app instanceof PgApp)) throw new Error('Postgres fixture required');
    const pg = app;
    const { publication } = await submit('CHANGES_REQUESTED');
    const forged = JSON.stringify({ by: 'owner', at: 1, reason: 'forged' });
    await expect(withActor(pg.pool, 'owner', (tx) => tx.query("UPDATE task_publications SET status = 'WITHDRAWN', withdrawn = $2::jsonb WHERE id = $1", [publication.id, forged]))).rejects.toMatchObject({ code: '42501' });
    await withdraw(publication);
    await expect(withActor(pg.pool, 'owner', (tx) => tx.query("UPDATE task_publications SET status = 'SUBMITTED', withdrawn = NULL WHERE id = $1", [publication.id]))).rejects.toMatchObject({ code: '22023' });
    await expect(ownerTestPool()!.query('UPDATE task_publications SET withdrawn = $2::jsonb WHERE id = $1', [publication.id, forged])).rejects.toMatchObject({ code: '22023' });
    await expect(ownerTestPool()!.query('UPDATE task_publication_entries SET poll_visible = true WHERE publication_id = $1', [publication.id])).rejects.toMatchObject({ code: '22023' });
    const draft = await app.createTask('owner', project.id, { ...fields, title: 'Late task' });
    await expect(ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'SUBMITTED', publication_id = $2, proposal_id = $3 WHERE task_id = $1", [draft.id, publication.id, publication.proposalId])).rejects.toMatchObject({ code: '22023' });
    await expect(withActor(pg.pool, 'owner', (tx) => tx.query('SELECT * FROM withdraw_task_publication_guarded($1, $2, $3)', [other.id, publication.id, 'Wrong project']))).rejects.toMatchObject({ code: 'P0002' });
  });

  it.skipIf(process.env.TEST_PG !== '1')('makes a binding that overlaps a withdrawal wait for it and then refuses', async () => {
    const { publication } = await submit('CHANGES_REQUESTED');
    const late = await app.createTask('owner', project.id, { ...fields, title: 'Concurrent task' });
    const withdrawal = await ownerTestPool()!.connect();
    const binding = await ownerTestPool()!.connect();
    try {
      // The table owner stands in for the definer function: it holds the publication row lock while withdrawing.
      await withdrawal.query('BEGIN');
      await withdrawal.query("UPDATE task_publications SET status = 'WITHDRAWN', withdrawn = $2::jsonb WHERE id = $1", [publication.id, JSON.stringify({ by: 'owner', at: 1, reason: 'Concurrent' })]);
      let settled = false;
      const bind = binding.query("UPDATE task_publication_entries SET state = 'SUBMITTED', publication_id = $2, proposal_id = $3 WHERE task_id = $1", [late.id, publication.id, publication.proposalId])
        .finally(() => { settled = true; });
      bind.catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(settled).toBe(false);
      await withdrawal.query('COMMIT');
      await expect(bind).rejects.toMatchObject({ code: '22023' });
    } finally {
      await withdrawal.query('ROLLBACK').catch(() => undefined);
      withdrawal.release();
      binding.release();
    }
  });
});
