import { describe, it, expect, afterAll } from 'vitest';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';
import { MultiplayerApp } from '../src/app.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import { emptyDatabase, hydrateDatabase } from '../src/models.js';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { persistDatabase, loadDatabase } from '../src/persist.js';
import { createPool, appDatabaseUrl } from '@multiplayer/db';
import { withActor } from '../src/pg/client.js';
import type { CreateTaskQuestionInput } from '../src/task-questions.js';
const fields = {
  title: 'Task',
  goal: 'Preserve task',
  body: 'Original task',
  acceptanceCriteria: ['Exact result'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/one.ts'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'pull_request',
};
async function fixture() {
  const app = await createTestApp();
  for (const id of ['owner', 'member', 'outsider'])
    await app.createSeedUser({
      id,
      email: id + '@question.invalid',
      username: 'question_' + id,
      displayName: id,
      password: 'password123',
    });
  const p = await app.createSeedProject('owner', {
    slug: 'task-questions',
    name: 'Synthetic questions',
    tagline: 'Local',
    descriptionMarkdown: 'Fixture',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  await app.joinCommunity('member', p.id);
  const workspace = await app.loadProjectWorkspace(p.slug, 'owner');
  const t = await app.createTask('owner', p.id, fields);
  const input: CreateTaskQuestionInput = {
    taskId: t.id,
    expectedTaskRevision: 1,
    channelId: workspace.channels[0]!.id,
    question: '  Which approach? 🙂\nExact text.',
    blockedWork: 'Implementation only',
    contextUrl: null,
    nonce: 'question-one',
  };
  return { app, p, t, input };
}
afterAll(async () => {
  await ownerTestPool()?.end();
});
describe('durable task questions', () => {
  it('pins context, records explicit decisions and replays exact history without changing tasks', async () => {
    const { app, p, t, input } = await fixture();
    const before = structuredClone(await app.getScopedTask(p.slug, t.id, 'owner'));
    const [a, b] = await Promise.all([
      app.createTaskQuestion('owner', p.slug, input),
      app.createTaskQuestion('owner', p.slug, input),
    ]);
    expect(a.id).toBe(b.id);
    expect(a.question).toBe(input.question);
    expect(a.matchesCurrentTaskRevision).toBe(true);
    expect(a.currentTaskRevisionId).toBe(t.revisionId);
    expect(a.latestDecision).toBeNull();
    await expect(
      app.createTaskQuestion('owner', p.slug, { ...input, question: 'changed' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const first = {
      expectedDecisionRevision: 0,
      disposition: 'WAIT' as const,
      answer: 'Wait for the benchmark.',
      citedProposalId: null,
      nonce: 'answer1',
    };
    const answers = await Promise.all([
      app.recordTaskQuestionDecision('owner', p.slug, a.id, first),
      app.recordTaskQuestionDecision('owner', p.slug, a.id, first),
    ]);
    expect(answers[0]!.recorded.id).toBe(answers[1]!.recorded.id);
    await expect(
      app.recordTaskQuestionDecision('owner', p.slug, a.id, { ...first, nonce: 'stale' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await app.recordTaskQuestionDecision('owner', p.slug, a.id, {
      ...first,
      expectedDecisionRevision: 1,
      disposition: 'CONTINUE',
      answer: 'Use the benchmark result.',
      nonce: 'answer2',
    });
    const replay = await app.recordTaskQuestionDecision('owner', p.slug, a.id, first);
    expect(replay.recorded.sequence).toBe(1);
    expect(replay.question.decisionRevision).toBe(2);
    expect(
      (await app.listTaskQuestionDecisions(p.slug, a.id, 'owner')).items.map((d) => d.disposition),
    ).toEqual(['WAIT', 'CONTINUE']);
    expect(await app.getScopedTask(p.slug, t.id, 'owner')).toEqual(before);
  });
  it('rejects community resolution and hides unpublished/private questions and foreign scopes', async () => {
    const { app, p, t, input } = await fixture();
    const q = await app.createTaskQuestion('owner', p.slug, input);
    for (const actor of [null, 'member', 'outsider'])
      await expect(app.getTaskQuestion(p.slug, q.id, actor)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    // Explicit legacy entry makes the synthetic task readable, without fake publication approval.
    if (app instanceof MultiplayerApp)
      app.db.taskPublicationEntries.find((e) => e.taskId === t.id)!.state = 'LEGACY_UNREVIEWED';
    else
      await ownerTestPool()!.query(
        "UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1",
        [t.id],
      );
    expect((await app.getTaskQuestion(p.slug, q.id, null)).id).toBe(q.id);
    await expect(
      app.recordTaskQuestionDecision('member', p.slug, q.id, {
        expectedDecisionRevision: 0,
        disposition: 'CONTINUE',
        answer: 'I vote yes',
        citedProposalId: null,
        nonce: 'not-maintainer',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.getTaskQuestion('missing', q.id, 'owner')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    if (app instanceof MultiplayerApp)
      app.db.projects.find((x) => x.id === p.id)!.visibility = 'PRIVATE';
    else
      await ownerTestPool()!.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [p.id]);
    for (const actor of [null, 'outsider'])
      await expect(app.getTaskQuestion(p.slug, q.id, actor)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    expect((await app.getTaskQuestion(p.slug, q.id, 'member')).id).toBe(q.id);
  });
  it('rejects open poll citations and stores actual decided choice separately from the decision', async () => {
    const { app, p, input } = await fixture();
    const q = await app.createTaskQuestion('owner', p.slug, input);
    const poll = await app.createProposal('owner', p.id, 'Choose', 'Context');
    const answer = {
      expectedDecisionRevision: 0,
      disposition: 'STOP' as const,
      answer: 'Do not implement this option.',
      citedProposalId: poll.id,
      nonce: 'cited',
    };
    await expect(
      app.recordTaskQuestionDecision('owner', p.slug, q.id, answer),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, false);
    const saved = await app.recordTaskQuestionDecision('owner', p.slug, q.id, answer);
    expect(saved.recorded.citation).toMatchObject({
      proposalId: poll.id,
      status: 'DECIDED_REJECTED',
      approvedOptionKey: null,
    });
    expect(saved.recorded.disposition).toBe('STOP');
  });
  it('rejects stale task creation and leaves historical answers bound to their original revision', async () => {
    const { app, p, t, input } = await fixture();
    const q = await app.createTaskQuestion('owner', p.slug, input);
    await app.updateTask('owner', t.id, { ...fields, title: 'New revision' }, 1);
    await expect(
      app.createTaskQuestion('owner', p.slug, { ...input, nonce: 'stale-task' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const answer = await app.recordTaskQuestionDecision('owner', p.slug, q.id, {
      expectedDecisionRevision: 0,
      disposition: 'CONTINUE',
      answer: 'For the original task only.',
      citedProposalId: null,
      nonce: 'old-revision',
    });
    expect(answer.question.taskRevision).toBe(1);
    expect(answer.question.currentTaskRevision).toBe(2);
    expect(answer.question.matchesCurrentTaskRevision).toBe(false);
  });
  it('traverses bounded questions and decision history with exact scope/size cursors', async () => {
    const { app, p, input } = await fixture();
    const ids = [];
    for (let i = 0; i < 201; i++)
      ids.push(
        (await app.createTaskQuestion('owner', p.slug, { ...input, nonce: 'page-' + i })).id,
      );
    let after: string | undefined;
    const got: string[] = [];
    do {
      const page = await app.listTaskQuestions(p.slug, input.taskId, 'owner', {
        limit: 100,
        ...(after ? { after } : {}),
      });
      expect(page.items.length).toBeLessThanOrEqual(100);
      got.push(...page.items.map((q) => q.id));
      after = page.hasMore ? page.nextCursor! : undefined;
    } while (after);
    expect(new Set(got)).toEqual(new Set(ids));
    expect(got).toHaveLength(201);
    for (let i = 0; i < 201; i++)
      await app.recordTaskQuestionDecision('owner', p.slug, ids[0]!, {
        expectedDecisionRevision: i,
        disposition: i % 2 ? 'CONTINUE' : 'WAIT',
        answer: 'Explicit answer ' + i,
        citedProposalId: null,
        nonce: 'history-' + i,
      });
    const history: number[] = [];
    let cursor: string | undefined;
    do {
      const h = await app.listTaskQuestionDecisions(p.slug, ids[0]!, 'owner', {
        limit: 100,
        ...(cursor ? { after: cursor } : {}),
      });
      expect(h.items.length).toBeLessThanOrEqual(100);
      history.push(...h.items.map((d) => d.sequence));
      cursor = h.hasMore ? h.nextCursor! : undefined;
    } while (cursor);
    expect(history).toEqual(Array.from({ length: 201 }, (_, i) => i + 1));
    const first = await app.listTaskQuestions(p.slug, input.taskId, 'owner', { limit: 1 });
    await expect(
      app.listTaskQuestions(p.slug, input.taskId, 'owner', { limit: 2, after: first.nextCursor! }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      app.listTaskQuestionDecisions(p.slug, ids[0]!, 'owner', { after: first.nextCursor! }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it.runIf(process.env.TEST_PG !== '1')(
    'persists exact records and rolls back a failed durable file write',
    async () => {
      const { app, p, input } = await fixture();
      expect(app).toBeInstanceOf(MultiplayerApp);
      const file = join(await mkdtemp(join(tmpdir(), 'questions-')), 'app.json');
      registerTaskPublicationPersistence(app as MultiplayerApp, (snapshot, commit) =>
        persistDatabase(snapshot, file, commit),
      );
      const q = await app.createTaskQuestion('owner', p.slug, input);
      const restored = new MultiplayerApp(await loadDatabase(file));
      expect(await restored.getTaskQuestion(p.slug, q.id, 'owner')).toEqual(q);
      const bytes = await readFile(file);
      registerTaskPublicationPersistence(app as MultiplayerApp, async () => {
        throw Error('disk failure');
      });
      await expect(
        app.recordTaskQuestionDecision('owner', p.slug, q.id, {
          expectedDecisionRevision: 0,
          disposition: 'CONTINUE',
          answer: 'Not persisted',
          citedProposalId: null,
          nonce: 'disk',
        }),
      ).rejects.toThrow('disk failure');
      expect((await app.getTaskQuestion(p.slug, q.id, 'owner')).latestDecision).toBeNull();
      expect(await readFile(file)).toEqual(bytes);
      expect(
        hydrateDatabase({ ...emptyDatabase(), taskQuestions: undefined } as never).taskQuestions,
      ).toEqual([]);
    },
  );
  it.runIf(process.env.TEST_PG === '1')(
    'enforces native read roles, append-only writes and guarded actor fields',
    async () => {
      const { app, p, t, input } = await fixture();
      const q = await app.createTaskQuestion('owner', p.slug, input);
      const pool = createPool(appDatabaseUrl(process.env.TEST_PG_URL!));
      try {
        const flags = await ownerTestPool()!.query(
          "SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname IN ('task_questions','task_question_decisions')",
        );
        expect(flags.rows).toHaveLength(2);
        expect(flags.rows.every((r) => r.relrowsecurity && r.relforcerowsecurity)).toBe(true);
        for (const sql of [
          "INSERT INTO task_questions(id) VALUES('forged')",
          "UPDATE task_questions SET created_by='member'",
          'DELETE FROM task_questions',
          'SELECT citation FROM task_question_decisions',
          'SELECT input FROM task_question_decisions',
          "INSERT INTO task_question_decisions(id) VALUES('forged')",
        ]) {
          await expect(withActor(pool, 'owner', (tx) => tx.query(sql))).rejects.toMatchObject({
            code: '42501',
          });
        }
        const hidden = await withActor(pool, 'member', (tx) =>
          tx.query('SELECT id FROM task_questions WHERE id=$1', [q.id]),
        );
        expect(hidden.rows).toEqual([]);
        await ownerTestPool()!.query(
          "UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1",
          [t.id],
        );
        const visible = await withActor(pool, 'member', (tx) =>
          tx.query('SELECT id FROM task_questions WHERE id=$1', [q.id]),
        );
        expect(visible.rows).toHaveLength(1);
        await expect(
          withActor(pool, 'member', (tx) =>
            tx.query('SELECT record_task_question_decision_guarded($1,$2,$3,$4::jsonb)', [
              p.slug,
              q.id,
              'qdc_fake',
              JSON.stringify({
                expectedDecisionRevision: 0,
                disposition: 'CONTINUE',
                answer: 'forge',
                citedProposalId: null,
                nonce: 'forge',
              }),
            ]),
          ),
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          withActor(pool, 'owner', (tx) =>
            tx.query('SELECT create_task_question_guarded($1,$2,$3::jsonb)', [
              p.slug,
              'qst_fake',
              JSON.stringify({ ...input, actorId: 'member' }),
            ]),
          ),
        ).rejects.toMatchObject({ code: '22023' });
        const decisions = await Promise.allSettled(
          ['left', 'right'].map((nonce) =>
            app.recordTaskQuestionDecision('owner', p.slug, q.id, {
              expectedDecisionRevision: 0,
              disposition: 'STOP',
              answer: nonce,
              citedProposalId: null,
              nonce,
            }),
          ),
        );
        expect(decisions.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
        expect(decisions.filter((d) => d.status === 'rejected')).toHaveLength(1);
        expect(
          (decisions.find((d) => d.status === 'rejected') as PromiseRejectedResult).reason,
        ).toMatchObject({ code: 'CONFLICT' });
      } finally {
        await pool.end();
      }
    },
  );

  it('uses existing maintainer roles and current membership without treating replies as decisions', async () => {
    const { app, p, t, input } = await fixture();
    if (app instanceof MultiplayerApp)
      app.db.taskPublicationEntries.find((e) => e.taskId === t.id)!.state = 'LEGACY_UNREVIEWED';
    else
      await ownerTestPool()!.query(
        "UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1",
        [t.id],
      );
    for (const role of [
      'ADMIN',
      'MAINTAINER',
      'REVIEWER',
      'BUILDER',
      'MEMBER',
      'OBSERVER',
      'SPONSOR',
    ] as const) {
      if (app instanceof MultiplayerApp)
        app.db.projectMembers.find((m) => m.projectId === p.id && m.userId === 'member')!.role =
          role;
      else
        await ownerTestPool()!.query(
          'UPDATE project_members SET role=$1 WHERE project_id=$2 AND user_id=$3',
          [role, p.id, 'member'],
        );
      const ask = app.createTaskQuestion('member', p.slug, { ...input, nonce: role });
      if (role === 'OBSERVER' || role === 'SPONSOR') {
        await expect(ask).rejects.toMatchObject({ code: 'FORBIDDEN' });
        continue;
      }
      const q = await ask;
      const answer = app.recordTaskQuestionDecision('member', p.slug, q.id, {
        expectedDecisionRevision: 0,
        disposition: 'WAIT',
        answer: 'Explicit ' + role,
        citedProposalId: null,
        nonce: 'role',
      });
      if (role === 'ADMIN' || role === 'MAINTAINER')
        expect((await answer).recorded.recordedBy).toBe('member');
      else await expect(answer).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    const q = await app.createTaskQuestion('owner', p.slug, { ...input, nonce: 'reply-only' });
    await app.postMessage('owner', input.channelId, 'Continue, maybe.', 'advisory-reply');
    expect((await app.getTaskQuestion(p.slug, q.id, 'owner')).latestDecision).toBeNull();
    if (app instanceof MultiplayerApp)
      app.db.projectMembers = app.db.projectMembers.filter(
        (m) => !(m.projectId === p.id && m.userId === 'member'),
      );
    else
      await ownerTestPool()!.query(
        'DELETE FROM project_members WHERE project_id=$1 AND user_id=$2',
        [p.id, 'member'],
      );
    await expect(
      app.createTaskQuestion('member', p.slug, { ...input, nonce: 'revoked' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('retains existing organization maintainer authority on public projects without adding membership', async () => {
    const { app } = await fixture();
    const org = await app.createOrganization('owner', {
      name: 'Organization',
      slug: 'questions-org',
    });
    if (app instanceof MultiplayerApp)
      app.db.organizationMembers.push({
        organizationId: org.id,
        userId: 'member',
        role: 'ORG_ADMIN',
      });
    else
      await ownerTestPool()!.query(
        'INSERT INTO org_members(organization_id,user_id,role) VALUES($1,$2,$3)',
        [org.id, 'member', 'ORG_ADMIN'],
      );
    const p = await app.createSeedProject('owner', {
      slug: 'org-task-questions',
      name: 'Organization project',
      tagline: 'Fixture',
      descriptionMarkdown: 'Local',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
      organizationId: org.id,
    });
    const task = await app.createTask('owner', p.id, fields);
    const workspace = await app.loadProjectWorkspace(p.slug, 'owner');
    const q = await app.createTaskQuestion('member', p.slug, {
      taskId: task.id,
      expectedTaskRevision: 1,
      channelId: workspace.channels[0]!.id,
      question: 'Org question',
      blockedWork: 'Task',
      contextUrl: null,
      nonce: 'org',
    });
    const decision = await app.recordTaskQuestionDecision('member', p.slug, q.id, {
      expectedDecisionRevision: 0,
      disposition: 'CONTINUE',
      answer: 'Recorded as existing org admin',
      citedProposalId: null,
      nonce: 'org-answer',
    });
    expect(decision.recorded.recordedBy).toBe('member');
  });
  it('rejects non-string dispositions and malformed UTF16 without writing either store', async () => {
    const { app, p, input } = await fixture();
    const invalidText = ['\ud800', '\udfff', 'before \ud800 after', '\ud800\ud800'];
    for (const key of [
      'question',
      'blockedWork',
      'contextUrl',
      'nonce',
      'taskId',
      'channelId',
    ] as const) {
      for (const value of invalidText) {
        await expect(
          app.createTaskQuestion('owner', p.slug, { ...input, [key]: value }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      }
    }
    expect((await app.listTaskQuestions(p.slug, input.taskId, 'owner')).items).toEqual([]);
    const q = await app.createTaskQuestion('owner', p.slug, input);
    const answer = {
      expectedDecisionRevision: 0,
      disposition: 'WAIT' as const,
      answer: 'Answer',
      citedProposalId: null,
      nonce: 'strict-answer',
    };
    for (const disposition of [['CONTINUE'], {}, null, true, 0])
      await expect(
        app.recordTaskQuestionDecision('owner', p.slug, q.id, { ...answer, disposition } as never),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    for (const key of ['answer', 'nonce', 'citedProposalId'] as const) {
      for (const value of invalidText)
        await expect(
          app.recordTaskQuestionDecision('owner', p.slug, q.id, { ...answer, [key]: value }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    expect((await app.getTaskQuestion(p.slug, q.id, 'owner')).decisionRevision).toBe(0);
    expect((await app.listTaskQuestionDecisions(p.slug, q.id, 'owner')).items).toEqual([]);
  });
  it('requires explicit URL authority and preserves valid scheme case and Unicode text exactly', async () => {
    const { app, p, input } = await fixture();
    for (const contextUrl of [
      'HTTPS:example.com',
      'http:/example.com',
      'https:////example.com',
      'https:///example.com',
      'https://',
      'https://?query',
      'https://user@example.com',
    ])
      await expect(
        app.createTaskQuestion('owner', p.slug, { ...input, contextUrl }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect((await app.listTaskQuestions(p.slug, input.taskId, 'owner')).items).toEqual([]);
    const question = '  Exact \ud83d\ude42 question\r\nNext line.';
    const answer = 'Answer \ud83c\udf0d\n  preserved.';
    for (const contextUrl of [
      'HTTPS://example.com/Case',
      'hTtP://Example.com/Path?Query=Case',
      'https://example.com/\ud83d\ude42',
    ]) {
      const q = await app.createTaskQuestion('owner', p.slug, {
        ...input,
        question,
        contextUrl,
        nonce: contextUrl,
      });
      expect(q.question).toBe(question);
      expect(q.contextUrl).toBe(contextUrl);
      const recorded = await app.recordTaskQuestionDecision('owner', p.slug, q.id, {
        expectedDecisionRevision: 0,
        disposition: 'CONTINUE',
        answer,
        citedProposalId: null,
        nonce: 'valid-pair',
      });
      expect(recorded.recorded.answer).toBe(answer);
      expect((await app.getTaskQuestion(p.slug, q.id, 'owner')).latestDecision?.answer).toBe(
        answer,
      );
    }
  });
});
