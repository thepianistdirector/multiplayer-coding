import { describe, it, expect } from 'vitest';
import { MultiplayerApp } from '@multiplayer/server';
import { callTandunaMcpTool, TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
async function fixture() {
  const app = new MultiplayerApp();
  await app.createSeedUser({
    id: 'owner',
    username: 'owner',
    email: 'owner@example.invalid',
    displayName: 'Owner',
    password: 'password123',
  });
  const p = await app.createSeedProject('owner', {
    slug: 'question-mcp',
    name: 'Question MCP',
    tagline: 'Fixture',
    descriptionMarkdown: 'Local only',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  const workspace = await app.loadProjectWorkspace(p.slug, 'owner');
  const t = await app.createTask('owner', p.id, {
    title: 'Task',
    goal: 'Goal',
    body: 'Body',
    acceptanceCriteria: ['Check'],
    repositoryId: null,
    baseSha: null,
    allowedPaths: [],
    prohibitedPaths: [],
    requiredCommands: [],
    networkPolicy: 'none',
    secretScope: [],
    maxExecutionPermissions: [],
    expectedArtifactType: null,
  });
  return {
    app,
    p,
    t,
    channelId: workspace.channels[0]!.id,
    ctx: { app, actorId: 'owner', saveApp: async () => {} },
  };
}
describe('MCP durable task questions', () => {
  it('uses native AppContract save/read/decision/history and exact retries', async () => {
    const { app, p, t, channelId, ctx } = await fixture();
    const input = {
      projectSlug: p.slug,
      taskId: t.id,
      expectedTaskRevision: t.revision,
      channelId,
      question: 'Which approach?',
      blockedWork: 'Implementation',
      nonce: 'mcp-question',
    };
    const created = await callTandunaMcpTool('tanduna.task_questions.create', input, ctx);
    expect(created?.isError).not.toBe(true);
    const id = created!.structuredContent!.id as string;
    expect((await app.getTaskQuestion(p.slug, id, 'owner')).question).toBe(input.question);
    const answer = {
      projectSlug: p.slug,
      questionId: id,
      expectedDecisionRevision: 0,
      disposition: 'WAIT',
      answer: 'Wait for maintainer review.',
      nonce: 'mcp-decision',
    };
    const recorded = await callTandunaMcpTool(
      'tanduna.task_questions.record_decision',
      answer,
      ctx,
    );
    expect(recorded?.isError).not.toBe(true);
    expect((await app.getTaskQuestion(p.slug, id, 'owner')).latestDecision?.disposition).toBe(
      'WAIT',
    );
    expect(
      (await callTandunaMcpTool('tanduna.task_questions.record_decision', answer, ctx))
        ?.structuredContent,
    ).toEqual(recorded?.structuredContent);
    expect(
      (
        await callTandunaMcpTool(
          'tanduna.task_questions.history',
          { projectSlug: p.slug, questionId: id },
          ctx,
        )
      )?.structuredContent?.items,
    ).toHaveLength(1);
  });
  it('rejects caller authority and missing revision before mutation, and scrubs inaccessible reads', async () => {
    const { app, p, t, channelId, ctx } = await fixture();
    const input = {
      projectSlug: p.slug,
      taskId: t.id,
      expectedTaskRevision: 1,
      channelId,
      question: 'Question',
      blockedWork: 'Work',
      nonce: 'mcp',
    };
    for (const extra of [
      { actorId: 'owner' },
      { observedAt: 1 },
      { expectedTaskRevision: undefined },
    ])
      expect(
        (await callTandunaMcpTool('tanduna.task_questions.create', { ...input, ...extra }, ctx))
          ?.isError,
      ).toBe(true);
    expect(app.db.taskQuestions).toHaveLength(0);
    expect(
      (
        await callTandunaMcpTool(
          'tanduna.task_questions.get',
          { projectSlug: 'hidden', questionId: 'missing' },
          ctx,
        )
      )?.isError,
    ).toBe(true);
  });
  it('publishes closed schemas and truthful annotations', () => {
    const tools = TANDUNA_MCP_TOOLS.filter((t) => t.name.startsWith('tanduna.task_questions.'));
    expect(tools).toHaveLength(5);
    expect(tools.every((t) => t.inputSchema.additionalProperties === false)).toBe(true);
    expect(tools.find((t) => t.name.endsWith('record_decision'))?.inputSchema.required).toContain(
      'expectedDecisionRevision',
    );
    expect(tools.filter((t) => t.annotations.readOnlyHint)).toHaveLength(3);
  });
  it('rejects malformed JSON enums, URLs and UTF16 through actual tool dispatch without writes', async () => {
    const { app, p, t, channelId, ctx } = await fixture();
    const question = {
      projectSlug: p.slug,
      taskId: t.id,
      expectedTaskRevision: t.revision,
      channelId,
      question: 'Question',
      blockedWork: 'Work',
      nonce: 'strict-question',
    };
    for (const fields of [
      { question: '\ud800' },
      { blockedWork: '\udfff' },
      { contextUrl: 'HTTPS:example.com' },
      { contextUrl: 'https:////example.com' },
    ]) {
      expect(
        (await callTandunaMcpTool('tanduna.task_questions.create', { ...question, ...fields }, ctx))
          ?.isError,
      ).toBe(true);
      expect(app.db.taskQuestions).toHaveLength(0);
    }
    const saved = await callTandunaMcpTool(
      'tanduna.task_questions.create',
      { ...question, question: 'Exact 🙂', contextUrl: 'HTTPS://example.com/Case' },
      ctx,
    );
    expect(saved?.isError).not.toBe(true);
    const questionId = saved!.structuredContent!.id as string;
    const decision = {
      projectSlug: p.slug,
      questionId,
      expectedDecisionRevision: 0,
      disposition: 'WAIT',
      answer: 'Answer',
      nonce: 'strict-decision',
    };
    for (const disposition of [['CONTINUE'], {}, null, false, 0]) {
      expect(
        (
          await callTandunaMcpTool(
            'tanduna.task_questions.record_decision',
            { ...decision, disposition },
            ctx,
          )
        )?.isError,
      ).toBe(true);
      expect(app.db.taskQuestionDecisions).toHaveLength(0);
    }
    expect(
      (
        await callTandunaMcpTool(
          'tanduna.task_questions.record_decision',
          { ...decision, answer: '\ud800' },
          ctx,
        )
      )?.isError,
    ).toBe(true);
    expect(app.db.taskQuestionDecisions).toHaveLength(0);
    const recorded = await callTandunaMcpTool(
      'tanduna.task_questions.record_decision',
      { ...decision, answer: 'Preserve 🌍' },
      ctx,
    );
    expect(recorded?.isError).not.toBe(true);
    expect(app.db.taskQuestionDecisions[0]?.input.answer).toBe('Preserve 🌍');
  });
});
