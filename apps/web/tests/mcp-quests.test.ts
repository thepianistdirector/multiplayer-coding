import { describe, expect, it, vi } from 'vitest';
import { type AppContract, type User } from '@multiplayer/server';
import { connectTestRepository, createTestApp } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { loadQuestBoard, readQuestFilters } from '../lib/quest-board';

const fields = {
  title: 'Parse empty files',
  goal: 'An empty file parses to an empty document',
  body: 'Today the parser throws on a zero-byte file.',
  acceptanceCriteria: ['An empty file returns an empty document'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/**'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};

function as(app: AppContract, actor: string) {
  const { POST } = createTandunaMcpHandlers({
    getApp: async () => app,
    saveApp: vi.fn(async () => {}),
    resolveActor: async () => ({ id: actor }) as User,
  });
  return async (name: string, args: object) => {
    const response = await POST(
      new Request('https://tanduna.test/api/mcp', {
        method: 'POST',
        headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'quests', method: 'tools/call', params: { name, arguments: args } }),
      }),
    );
    return (await response.json()).result;
  };
}

async function fixture() {
  const app = await createTestApp();
  for (const id of ['owner', 'newcomer'])
    await app.createSeedUser({ id, email: `${id}@quests.test`, username: `quests_${id}`, displayName: id, password: 'password123' });
  const project = await app.createSeedProject('owner', {
    name: 'Parser', slug: 'parser', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
  });
  await connectTestRepository(project.id, 'owner');
  return { app, project, owner: as(app, 'owner'), newcomer: as(app, 'newcomer') };
}

describe('MCP quest tools', () => {
  it('offers six quest tools and no task tools', () => {
    const names = TANDUNA_MCP_TOOLS.map((tool) => tool.name);
    expect(names.filter((name) => name.startsWith('tanduna.quests.'))).toEqual(
      ['list', 'get', 'create', 'update', 'claim', 'release'].map((verb) => `tanduna.quests.${verb}`),
    );
    expect(names.filter((name) => name.startsWith('tanduna.tasks.'))).toEqual([]);
  });

  it('finds the same public quest by command or allowed file in the board and MCP', async () => {
    const { app, owner, newcomer } = await fixture();
    const created = await owner('tanduna.quests.create', { projectSlug: 'parser', fields, publish: true });
    const id = created.structuredContent.quest.id as string;
    for (const query of ['PNPM', 'src/**']) {
      const board = await loadQuestBoard(app, readQuestFilters({ q: query, open: '1' }));
      expect(board.quests.map((row) => row.task.id)).toEqual([id]);
      const fromTool = await newcomer('tanduna.quests.list', { query, available: true });
      expect(fromTool.structuredContent).toMatchObject({ total: 1, quests: [{ id }], nextCursor: null });
    }
  });

  it('takes a new account from finding a quest to holding its brief', async () => {
    const { app, owner, newcomer } = await fixture();
    const created = await owner('tanduna.quests.create', { projectSlug: 'parser', fields, publish: true });
    const questId = created.structuredContent.quest.id as string;

    const found = await newcomer('tanduna.quests.list', {});
    expect(found.structuredContent).toMatchObject({
      total: 1,
      quests: [{ id: questId, projectSlug: 'parser', title: fields.title, claimedBy: null, available: true }],
    });

    const front = async () => (await loadQuestBoard(app, readQuestFilters({}))).quests[0]!.task;
    expect((await front()).claim).toBeNull();
    const claimed = await newcomer('tanduna.quests.claim', { projectSlug: 'parser', questId });
    expect(claimed.structuredContent.quest).toMatchObject({ id: questId, status: 'CLAIMED' });
    expect(claimed.structuredContent.brief).toContain(fields.title);
    expect(claimed.structuredContent.brief).toContain(`quest/${questId.slice(4, 12)}`);
    // No GitHub account linked yet, so the answer says what to do before the pull request.
    expect(claimed.structuredContent.nextStep).toContain('Link your GitHub account');

    expect((await newcomer('tanduna.quests.list', { available: true })).structuredContent.total).toBe(0);
    expect((await owner('tanduna.quests.list', {})).structuredContent.quests).toMatchObject([{ id: questId, available: false }]);
    expect((await owner('tanduna.quests.list', { projectSlug: 'parser' })).structuredContent.quests).toMatchObject([{ id: questId, available: false }]);
    const detail = async () => (await newcomer('tanduna.quests.get', { projectSlug: 'parser', questId })).structuredContent.quest;
    expect(await detail()).toMatchObject({ id: questId, status: 'CLAIMED', available: false });
    expect((await front()).claim?.userId).toBe('newcomer');
    const released = await newcomer('tanduna.quests.release', { questId });
    expect(released.structuredContent.quest).toMatchObject({ id: questId, status: 'READY' });
    expect(await detail()).toMatchObject({ id: questId, status: 'READY', available: true });
    expect((await front()).claim).toBeNull();
  });

  it('reads a quest, its brief and its Gauntlet rules in one call', async () => {
    const { owner, newcomer } = await fixture();
    const questId = (await owner('tanduna.quests.create', { projectSlug: 'parser', fields, publish: true })).structuredContent.quest.id;

    const read = await newcomer('tanduna.quests.get', { projectSlug: 'parser', questId });
    expect(JSON.parse(read.content[0].text)).toEqual(read.structuredContent);
    expect(read.structuredContent.quest).toMatchObject({ id: questId, available: true, fields: { title: fields.title } });
    expect(read.structuredContent.brief).toContain(fields.goal);
    expect(read.structuredContent.briefFilename).toMatch(/\.md$/);
    expect(read.structuredContent.gauntlet).toMatchObject({ budget: 600, pulls: [] });
  });

  it('keeps a visible draft unavailable and does not disclose it to a visitor', async () => {
    const { owner, newcomer } = await fixture();
    const questId = (await owner('tanduna.quests.create', { projectSlug: 'parser', fields })).structuredContent.quest.id;
    const scope = { projectSlug: 'parser', questId };
    const draft = await owner('tanduna.quests.get', scope);
    expect(draft.structuredContent.quest.available).toBe(false);
    const hidden = await newcomer('tanduna.quests.get', scope);
    expect(hidden).toEqual(await newcomer('tanduna.quests.get', { ...scope, questId: 'tsk_absent' }));
    expect(hidden.structuredContent.error.code).toBe('NOT_FOUND');
    expect(hidden.structuredContent).not.toHaveProperty('quest');
  });

  it('changes one thing per update: publish, size, text, then close', async () => {
    const { owner } = await fixture();
    const questId = (await owner('tanduna.quests.create', { projectSlug: 'parser', fields })).structuredContent.quest.id;
    const scope = { projectSlug: 'parser', questId };

    const edited = await owner('tanduna.quests.update', { ...scope, fields: { ...fields, title: 'Parse blank files' } });
    expect(edited.structuredContent.quest.fields.title).toBe('Parse blank files');
    expect((await owner('tanduna.quests.update', { ...scope, publish: true })).structuredContent.quest.status).toBe('READY');
    expect((await owner('tanduna.quests.update', { ...scope, gauntlet: { sizeClass: 'S' } })).structuredContent.gauntlet.budget).toBe(300);

    const two = await owner('tanduna.quests.update', { ...scope, publish: true, gauntlet: null });
    expect(two.isError).toBe(true);
    expect(two.content[0].text).toBe('Send exactly one of fields, publish, close, done or gauntlet.');

    const revision = (await owner('tanduna.quests.get', scope)).structuredContent.quest.revision;
    const closed = await owner('tanduna.quests.update', { ...scope, expectedRevision: revision, close: { reason: 'Already built' } });
    expect(closed.structuredContent.quest.status).toBe('CANCELLED');
    expect((await owner('tanduna.quests.get', scope)).structuredContent.quest.available).toBe(false);
  });

  it('says how to get the brief when it cannot be read once the claim is saved', async () => {
    const app = {
      getScopedTask: vi.fn(async () => ({ task: { id: 'tsk_1' } })),
      getSourceControlIdentity: vi.fn(async () => ({ login: 'octo' })),
      claimTask: vi.fn(async () => ({ id: 'tsk_1', status: 'CLAIMED' })),
      getTaskWorkBrief: vi.fn(async () => { throw new Error('read failed'); }),
    } as unknown as AppContract;

    const claimed = await as(app, 'owner')('tanduna.quests.claim', { projectSlug: 'parser', questId: 'tsk_1' });

    expect(claimed.isError).toBe(false);
    expect(claimed.structuredContent).toMatchObject({ quest: { status: 'CLAIMED' }, brief: null, briefNextStep: expect.stringContaining('tanduna.quests.get') });
  });

  it.each(['', ' ', '-1', '1.5', 'next', null])('refuses a cursor that no listing returned: %j', async (cursor) => {
    const searchPublicQuests = vi.fn();
    const result = await as({ searchPublicQuests } as unknown as AppContract, 'owner')('tanduna.quests.list', { cursor });
    expect(result.isError).toBe(true);
    expect(searchPublicQuests).not.toHaveBeenCalled();
  });

  it('marks a quest done from the pull request that merged it', async () => {
    const markQuestDone = vi.fn(async () => ({ id: 'tsk_done', status: 'DONE' }));
    const app = { getScopedTask: vi.fn(async () => ({ task: { id: 'tsk_done' } })), markQuestDone } as unknown as AppContract;

    const result = await as(app, 'owner')('tanduna.quests.update', { projectSlug: 'parser', questId: 'tsk_done', done: { pullNumber: 7 } });

    expect(result.structuredContent.quest).toMatchObject({ status: 'DONE' });
    expect(markQuestDone).toHaveBeenCalledExactlyOnceWith('owner', 'tsk_done', 7);
  });
});

describe('what the tools say about finishing a quest', () => {
  const description = (name: string) => TANDUNA_MCP_TOOLS.find((tool) => tool.name === name)!.description;

  it('distinguishes current availability from saved status and personal eligibility', () => {
    expect(description('tanduna.quests.get')).toMatch(/quest\.available.*READY.*claim limits/i);
  });

  it('says a merge closes the quest, and done is only for one still open afterwards', () => {
    expect(description('tanduna.quests.update')).toContain('still open after its work merged');
    expect(description('tanduna.quests.update')).not.toContain('pull request that passed the Gauntlet)');
    expect(description('tanduna.review.list')).toContain('merging one normally closes its quest');
  });
});
