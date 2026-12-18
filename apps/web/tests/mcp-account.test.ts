import { type AppContract, type User } from '@multiplayer/server';
import { describe, expect, it, vi } from 'vitest';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { connectTestRepository, createTestApp } from '../../../packages/server/tests/helpers/test-app';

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
        body: JSON.stringify({ jsonrpc: '2.0', id: 'account', method: 'tools/call', params: { name, arguments: args } }),
      }),
    );
    return (await response.json()).result;
  };
}

async function fixture() {
  const app = await createTestApp();
  for (const id of ['owner', 'newcomer'])
    await app.createSeedUser({ id, email: `${id}@account.test`, username: `account_${id}`, displayName: id, password: 'password123' });
  const project = await app.createSeedProject('owner', {
    name: 'Parser', slug: 'parser', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
  });
  await connectTestRepository(project.id, 'owner');
  return { app, owner: as(app, 'owner'), newcomer: as(app, 'newcomer') };
}

const fields = {
  title: 'Parse empty files', goal: 'An empty file parses', body: 'Handle it.', acceptanceCriteria: ['No crash'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/parser.ts'], prohibitedPaths: [], requiredCommands: [],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
};

describe('MCP account, review and project tools', () => {
  it('offers twelve tools', () => {
    expect(TANDUNA_MCP_TOOLS.map((tool) => tool.name).sort()).toEqual(
      [
        'me.get',
        'projects.create', 'projects.get', 'projects.search', 'projects.update',
        'quests.claim', 'quests.create', 'quests.get', 'quests.list', 'quests.release', 'quests.update',
        'review.list',
      ].map((name) => `tanduna.${name}`),
    );
  });

  it('publishes a schema that asks for exactly one project change', () => {
    const schema = TANDUNA_MCP_TOOLS.find((tool) => tool.name === 'tanduna.projects.update')!.inputSchema;
    // projectSlug is required and nothing unknown is allowed, so two properties means one change.
    expect(schema).toMatchObject({ required: ['projectSlug'], additionalProperties: false, minProperties: 2, maxProperties: 2 });
  });

  it('tells a new account who it is, what it holds and what it was told', async () => {
    const { owner, newcomer } = await fixture();
    const empty = await newcomer('tanduna.me.get', {});
    expect(empty.structuredContent).toEqual({
      githubAccount: null,
      claimedQuests: [],
      repositoryCandidates: [],
      projectCreationUrl: '/new',
      inbox: { items: [], nextCursor: null },
    });

    const questId = (await owner('tanduna.quests.create', { projectSlug: 'parser', fields, publish: true })).structuredContent.quest.id;
    await newcomer('tanduna.quests.claim', { projectSlug: 'parser', questId });

    const holding = await newcomer('tanduna.me.get', {});
    expect(holding.structuredContent.claimedQuests).toMatchObject([{ questId, projectSlug: 'parser', title: fields.title, status: 'CLAIMED' }]);
    expect(holding.structuredContent.claimedQuests[0]).not.toHaveProperty('taskId');
  });

  it('pages and filters the inbox through me.get', async () => {
    const queryInbox = vi.fn(async () => ({ items: [], nextCursor: 'next' }));
    const app = {
      getSourceControlIdentity: vi.fn(async () => ({ login: 'octo' })),
      listClaimedQuests: vi.fn(async () => []),
      listGitHubRepositoryCandidates: vi.fn(async () => []),
      queryInbox,
    } as unknown as AppContract;
    const call = as(app, 'owner');

    const read = await call('tanduna.me.get', { inbox: { state: 'UNREAD', limit: 5, cursor: 'c1' } });
    expect(read.structuredContent).toMatchObject({ githubAccount: { login: 'octo' }, inbox: { nextCursor: 'next' } });
    expect(queryInbox).toHaveBeenCalledExactlyOnceWith('owner', { state: 'UNREAD', limit: 5, cursor: 'c1' });

    expect((await call('tanduna.me.get', { inbox: { state: 'SOMEDAY' } })).isError).toBe(true);
  });

  it('lists the pull requests waiting for a maintainer', async () => {
    const waiting = {
      projectSlug: 'parser', projectName: 'Parser', taskId: 'tsk_1', questTitle: fields.title, pullNumber: 7,
      title: 'Parse empty files', htmlUrl: 'https://github.com/octo/parser/pull/7', authorLogin: 'newcomer',
      changedLines: 12, budget: 600, passedAt: 1,
    };
    const listReviewQueuePage = vi.fn(async () => ({
      items: [{ ...waiting, evidence: { headSha: 'a'.repeat(40), checks: [], publishState: 'NONE' }, futureField: 'web only' }],
      nextCursor: 'page-2',
    }));
    const call = as({ listReviewQueuePage } as unknown as AppContract, 'owner');

    const read = await call('tanduna.review.list', {});

    const { taskId, ...rest } = waiting;
    expect(read.structuredContent).toEqual({ pullRequests: [{ ...rest, questId: taskId }], nextCursor: 'page-2' });
    expect(listReviewQueuePage).toHaveBeenCalledExactlyOnceWith('owner', {});

    // The next page is asked for with the cursor the last one returned, and nothing else is accepted.
    await call('tanduna.review.list', { cursor: 'page-2' });
    expect(listReviewQueuePage).toHaveBeenLastCalledWith('owner', { after: 'page-2' });
    expect((await call('tanduna.review.list', { cursor: 7 })).isError).toBe(true);
    expect((await call('tanduna.review.list', { page: 2 })).isError).toBe(true);
  });

  it('changes one thing about a project per update', async () => {
    const { owner, newcomer } = await fixture();
    const before = (await owner('tanduna.projects.get', { projectSlug: 'parser' })).structuredContent.project;

    const renamed = await owner('tanduna.projects.update', {
      projectSlug: 'parser',
      identity: { expected: { name: before.name, tagline: before.tagline }, content: { name: 'Parser kit', tagline: 'Parses files' } },
    });
    expect(renamed.structuredContent.project).toMatchObject({ slug: 'parser', name: 'Parser kit' });

    const moved = await owner('tanduna.projects.update', { projectSlug: 'parser', category: { expected: before.category, content: 'developer tools' } });
    expect(moved.structuredContent.project).toMatchObject({ category: 'developer tools' });

    const two = await owner('tanduna.projects.update', { projectSlug: 'parser', removeImage: { imageId: 'x' }, category: { expected: 'developer tools', content: 'games' } });
    expect(two.isError).toBe(true);
    expect(two.content[0].text).toBe('Send exactly one of story, identity, category, roadmap, questPlan, addImage or removeImage.');

    const stranger = await newcomer('tanduna.projects.update', { projectSlug: 'parser', category: { expected: 'developer tools', content: 'games' } });
    expect(stranger.structuredContent.error.code).toBe('FORBIDDEN');
  });
});
