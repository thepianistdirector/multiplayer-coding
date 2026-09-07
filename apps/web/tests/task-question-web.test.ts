import { describe, it, expect, vi } from 'vitest';
import { MultiplayerApp } from '@multiplayer/server';
import { DomainError } from '@multiplayer/domain';
import {
  parseAskForm,
  parseAnswerForm,
  parseProjectPollReference,
  validQuestionText,
  validQuestionUrl,
} from '../lib/task-question-form';
import {
  loadTaskQuestionSection,
  parseTaskQuestionQuery,
  readTaskQuestionState,
  runAskQuestion,
  runRecordAnswer,
  taskQuestionDto,
} from '../lib/task-question-web';

const fields = {
  title: 'Task',
  goal: 'Goal',
  body: 'Body',
  acceptanceCriteria: ['Check'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: [],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const answer = (nonce = 'answer-attempt-0001', expected = '0') =>
  form({
    disposition: 'WAIT',
    answer: '  Preserve this answer. 🙂\nLine two.',
    poll: '',
    expectedDecisionRevision: expected,
    nonce,
  });
async function fixture() {
  const app = new MultiplayerApp();
  for (const id of ['owner', 'member'])
    await app.createSeedUser({
      id,
      username: id,
      email: `${id}@question-web.invalid`,
      displayName: id,
      password: 'password123',
    });
  const project = await app.createSeedProject('owner', {
    slug: 'question-web',
    name: 'Question web',
    tagline: 'Fixture',
    descriptionMarkdown: 'Local',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  await app.joinCommunity('member', project.id);
  const task = await app.createTask('owner', project.id, fields);
  const workspace = await app.loadProjectWorkspace(project.slug, 'owner');
  const scope = { slug: project.slug, taskId: task.id };
  const ask = form({
    question: '  Which approach? 🙂\nExact text.',
    blockedWork: 'Implementing only',
    channelId: workspace.channels[0]!.id,
    contextUrl: '',
    expectedTaskRevision: String(task.revision),
    nonce: 'ask-attempt-000001',
  });
  return { app, project, task, workspace, scope, ask };
}
describe('task question web boundary', () => {
  it.each(['https:////example.invalid', 'https://example.invalid/path\u0001tail'])(
    'rejects malformed Context before native dispatch: %s',
    async (contextUrl) => {
      const { app, scope, ask } = await fixture();
      ask.set('contextUrl', contextUrl);
      const create = vi.spyOn(app, 'createTaskQuestion');
      expect(await runAskQuestion(app, 'owner', scope, ask)).toMatchObject({
        status: 'invalid',
        draft: { contextUrl },
        errors: [expect.objectContaining({ field: 'contextUrl' })],
      });
      expect(create).not.toHaveBeenCalled();
    },
  );
  it('preserves Unicode scalar text and exact addresses without repair', () => {
    expect(validQuestionText('🙂'.repeat(4000), 4000)).toBe(true);
    expect(validQuestionText('🙂'.repeat(4001), 4000)).toBe(false);
    for (const value of ['\ud800', '\udc00', 'word\0', ' \n'])
      expect(validQuestionText(value, 4000)).toBe(false);
    const data = form({
      question: '  Text\r\n🙂  ',
      blockedWork: ' Work ',
      channelId: 'channel_1',
      contextUrl: 'https://example.invalid/a',
      expectedTaskRevision: '1',
      nonce: 'ask-attempt-000001',
    });
    expect(parseAskForm(data, 'task_1')).toMatchObject({
      ok: true,
      input: {
        question: '  Text\r\n🙂  ',
        blockedWork: ' Work ',
        contextUrl: 'https://example.invalid/a',
      },
    });
    expect(validQuestionUrl('https://example.invalid/\ud800')).toBe(false);
    // FormData converts WebIDL USVString lone surrogates to U+FFFD before our parser receives them.
    for (const bad of [
      ' https://example.invalid',
      'https://example.invalid ',
      'https://u:p@example.invalid',
      'https://example.invalid\\a',
      'https://example.invalid/\0',
      'javascript:alert(1)',
    ]) {
      data.set('contextUrl', bad);
      expect(parseAskForm(data, 'task_1').ok).toBe(false);
    }
  });
  it('rejects duplicate fields, file values, forged actor fields and invalid revisions', () => {
    const clean = answer();
    expect(parseAnswerForm(clean, 'project', 'https://tanduna.com').ok).toBe(true);
    for (const mutate of [
      (data: FormData) => data.append('answer', 'second'),
      (data: FormData) => data.set('actorId', 'owner'),
      (data: FormData) => data.set('answer', new Blob(['not text'])),
      (data: FormData) => data.set('expectedDecisionRevision', '-1'),
      (data: FormData) => data.set('expectedDecisionRevision', '1e2'),
      (data: FormData) => data.set('nonce', 'short'),
    ]) {
      const data = answer();
      mutate(data);
      expect(parseAnswerForm(data, 'project', 'https://tanduna.com').ok).toBe(false);
    }
  });
  it('accepts only canonical same-project poll links', () => {
    for (const good of [
      '/p/project/proposals/prp_1',
      'https://tanduna.com/p/project/proposals/prp_1',
    ])
      expect(parseProjectPollReference(good, 'project', 'https://tanduna.com')).toBe('prp_1');
    for (const bad of [
      'prp_1',
      '//tanduna.com/p/project/proposals/prp_1',
      'https://other.invalid/p/project/proposals/prp_1',
      '/p/other/proposals/prp_1',
      '/p/project/proposals/prp_1#x',
      '/p/project/proposals/prp_1?x=1',
      '/p/project/proposals/prp_1 ',
      'https://user@tanduna.com/p/project/proposals/prp_1',
      '/p/project/x/../proposals/prp_1',
      '/p/project/proposals/prp%2f1',
      '/p/project/proposals/prp_1/',
    ])
      expect(parseProjectPollReference(bad, 'project', 'https://tanduna.com')).toBeNull();
  });
  it('keeps the exact create attempt replayable after its task revision changes', async () => {
    const { app, task, scope, ask } = await fixture();
    const before = await runAskQuestion(app, 'owner', scope, ask);
    expect(before.status).toBe('saved');
    await app.updateTask('owner', task.id, { ...fields, title: 'Revision two' }, 1);
    expect(await runAskQuestion(app, 'owner', scope, ask)).toEqual(before);
    expect((await app.listTaskQuestions(scope.slug, task.id, 'owner')).items).toHaveLength(1);
    const changed = new FormData();
    for (const [k, v] of ask) changed.append(k, v);
    changed.set('question', 'Altered');
    expect(await runAskQuestion(app, 'owner', scope, changed)).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
      draft: { nonce: 'ask-attempt-000001', expectedTaskRevision: '1', question: 'Altered' },
    });
  });
  it('replays the old decision without writing again or replacing the latest answer', async () => {
    const { app, task, scope, ask, workspace } = await fixture();
    const q = await runAskQuestion(app, 'owner', scope, ask);
    if (q.status !== 'saved') throw Error('fixture');
    const first = await runRecordAnswer(
      app,
      'owner',
      scope,
      q.questionId,
      'https://tanduna.com',
      answer(),
    );
    const newer = answer('answer-attempt-0002', '1');
    newer.set('disposition', 'CONTINUE');
    newer.set('answer', 'Latest');
    expect(
      (await runRecordAnswer(app, 'owner', scope, q.questionId, 'https://tanduna.com', newer))
        .status,
    ).toBe('saved');
    expect(
      await runRecordAnswer(app, 'owner', scope, q.questionId, 'https://tanduna.com', answer()),
    ).toEqual(first);
    const section = await loadTaskQuestionSection(app, scope, 'owner', task.revision, workspace, {
      question: q.questionId,
    });
    expect(section.selected?.latest).toMatchObject({
      sequence: 2,
      answer: 'Latest',
      disposition: 'CONTINUE',
    });
    expect(section.history).toBeNull();
    expect(
      (await app.listTaskQuestionDecisions(scope.slug, q.questionId, 'owner')).items,
    ).toHaveLength(2);
  });
  it('never classifies generic conflicts by message or changes the submitted attempt', async () => {
    const { app, scope, ask } = await fixture();
    const create = vi.spyOn(app, 'createTaskQuestion');
    for (const message of ['nonce mismatch', 'stale revision', 'serialization failure']) {
      create.mockRejectedValueOnce(new DomainError('CONFLICT', message));
      expect(await runAskQuestion(app, 'owner', scope, ask)).toEqual({
        status: 'rejected',
        reason: 'conflict',
        message: 'This submission conflicts with the saved record.',
        draft: Object.fromEntries(ask),
      });
    }
    create.mockRejectedValueOnce(Error('lost acknowledgement'));
    expect(await runAskQuestion(app, 'owner', scope, ask)).toMatchObject({
      status: 'rejected',
      reason: 'unconfirmed',
      draft: Object.fromEntries(ask),
    });
    expect(create).toHaveBeenCalledTimes(4);
  });
  it('enforces same-task routes and current native decision authority', async () => {
    const { app, project, scope, ask } = await fixture();
    const q = await runAskQuestion(app, 'owner', scope, ask);
    if (q.status !== 'saved') throw Error('fixture');
    const other = await app.createTask('owner', project.id, fields);
    const write = vi.spyOn(app, 'recordTaskQuestionDecision');
    expect(
      await runRecordAnswer(
        app,
        'owner',
        { ...scope, taskId: other.id },
        q.questionId,
        'https://tanduna.com',
        answer(),
      ),
    ).toMatchObject({ status: 'rejected', reason: 'unavailable' });
    expect(write).not.toHaveBeenCalled();
    app.db.taskPublicationEntries.find((e) => e.taskId === scope.taskId)!.state =
      'LEGACY_UNREVIEWED';
    expect(
      await runRecordAnswer(app, 'member', scope, q.questionId, 'https://tanduna.com', answer()),
    ).toMatchObject({ status: 'rejected', reason: 'unavailable' });
    expect(
      (await app.listTaskQuestionDecisions(scope.slug, q.questionId, 'owner')).items,
    ).toHaveLength(0);
    expect(
      await readTaskQuestionState(app, 'owner', { ...scope, taskId: other.id }, q.questionId),
    ).toMatchObject({ status: 'failed' });
  });
  it('rejects malformed query scopes locally while leaving unrelated page parameters alone', () => {
    for (const query of [
      { question: ['q1', 'q2'] },
      { history: '1' },
      { question: 'q1', history: '2' },
      { question: 'q1', historyAfter: 'cursor' },
      { questionsAfter: ['one'] },
      { question: '../secret' },
    ])
      expect(() => parseTaskQuestionQuery(query)).toThrow(
        expect.objectContaining({ code: 'INVALID_INPUT' }),
      );
    expect(
      parseTaskQuestionQuery({ notice: 'claimed', question: 'q1', history: '1' }),
    ).toMatchObject({ question: 'q1', showingHistory: true });
  });
  it('projects only scoped display data, keeping redacted citations absent', async () => {
    const { app, scope, ask, workspace } = await fixture();
    const q = await runAskQuestion(app, 'owner', scope, ask);
    if (q.status !== 'saved') throw Error('fixture');
    await runRecordAnswer(app, 'owner', scope, q.questionId, 'https://tanduna.com', answer());
    const view = await app.getTaskQuestion(scope.slug, q.questionId, 'owner');
    const dto = taskQuestionDto(
      {
        ...view,
        createdBy: 'unlisted',
        latestDecision: { ...view.latestDecision!, recordedBy: 'unlisted', citation: null },
      },
      scope.slug,
      workspace,
    );
    expect(dto.askedBy).toBe('Unknown');
    expect(dto.latest?.by).toBe('Unknown');
    expect(dto.latest?.poll).toBeNull();
    for (const field of [
      'createdBy',
      'recordedBy',
      'taskRevisionId',
      'currentTaskRevisionId',
      'projectId',
      'nonce',
      'input',
    ])
      expect(JSON.stringify(dto)).not.toContain(`"${field}"`);
  });
  it('uses hasMore for bounded pagination and fetches history only deliberately', async () => {
    const { app, task, scope, ask, workspace } = await fixture();
    for (let i = 0; i < 26; i++) {
      ask.set('nonce', `question-attempt-${String(i).padStart(4, '0')}`);
      expect((await runAskQuestion(app, 'owner', scope, ask)).status).toBe('saved');
    }
    const history = vi.spyOn(app, 'listTaskQuestionDecisions');
    const first = await loadTaskQuestionSection(app, scope, 'owner', task.revision, workspace, {});
    expect(first.questions).toHaveLength(25);
    expect(first.questionsNext).not.toBeNull();
    expect(history).not.toHaveBeenCalled();
    const next = await loadTaskQuestionSection(app, scope, 'owner', task.revision, workspace, {
      questionsAfter: first.questionsNext!,
    });
    expect(next.questions).toHaveLength(1);
    expect(next.questionsNext).toBeNull();
    expect(new Set([...first.questions, ...next.questions].map((q) => q.id)).size).toBe(26);
    await expect(
      loadTaskQuestionSection(app, scope, 'owner', task.revision, workspace, {
        questionsAfter: 'tampered',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
