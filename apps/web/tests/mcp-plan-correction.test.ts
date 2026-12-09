import { describe, expect, it, vi } from 'vitest';
import { defaultAdapters, type AppContract, type User } from '@multiplayer/server';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';

const fields: TaskRevisionFields = { title: 'Original quest', goal: 'Keep goal', body: 'Body', acceptanceCriteria: ['First'], repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['echo fixture'], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'draft_pull_request' };
const slug = 'mcp-correction';

async function fixture(reviewed = true) {
  const adapters = defaultAdapters();
  adapters.taskPublicationReview = { mode: 'responses', async review(request) { return { requestId: request.requestId, snapshotHash: request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'CHANGES_REQUESTED', startedAt: 1, summary: 'Synthetic review, no provider called.', limitations: ['Fixture only'], findings: [{ taskId: request.snapshot.tasks[0]!.taskId, category: 'acceptance', severity: 'blocking', detail: 'Add a measurable result.' }], evidence: { kind: 'fixture', responseId: 'local', requestedModel: 'fixture', model: 'fixture', providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } }; } };
  const app = await createTestApp({ adapters });
  for (const id of ['owner', 'member']) await app.createSeedUser({ id, email: `${id}@mcp-correction.test`, username: `mcpcorr_${id}`, displayName: id, password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'LOCAL MCP correction', slug, tagline: 'Local fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: null });
  await app.joinCommunity('member', project.id);
  const tasks = [await app.createTask('owner', project.id, fields), await app.createTask('owner', project.id, { ...fields, title: 'Second quest' })];
  const poll = await app.createProposal('owner', project.id, 'Original poll', 'Poll prose');
  const submitted = await app.submitTaskPublication('owner', project.id, { proposalId: poll.id, optionKey: 'yes', taskIds: tasks.map((t) => t.id), waves: [{ id: 'wave-1', name: 'First wave', taskIds: tasks.map((t) => t.id) }], dependencies: [{ taskId: tasks[1]!.id, dependsOnTaskIds: [tasks[0]!.id] }] });
  const publication = reviewed ? await app.reviewTaskPublication('owner', submitted.id) : submitted;
  return { app, publication };
}

function transport(app: AppContract, actor = 'owner') {
  const saveApp = vi.fn(async (_app: AppContract) => {});
  const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp, resolveActor: async () => ({ id: actor }) as User });
  return {
    saveApp,
    call: async (args: object) => {
      const response = await POST(new Request('https://tanduna.test/api/mcp', { method: 'POST', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'correction', method: 'tools/call', params: { name: 'tanduna.task_publications.create_correction', arguments: args } }) }));
      expect(response.status).toBe(200);
      return (await response.json()).result;
    },
  };
}

describe('tanduna.task_publications.create_correction', () => {
  it('copies a plan whose review requested changes into one editable draft, the same on retry', async () => {
    const { app, publication } = await fixture();
    const before = await app.getTaskPublication(slug, publication.id, 'owner');
    const { call, saveApp } = transport(app);
    const args = { projectSlug: slug, publicationId: publication.id, reviewStartedAt: publication.review.startedAt, title: 'Corrected poll', requestKey: 'ceo-fix-1' };
    const stale = await transport(app).call({ ...args, reviewStartedAt: 0 });
    expect(stale.isError).toBe(true);
    expect(stale.content[0].text).toContain('review changed');
    const first = await call(args);
    expect(first.isError).toBe(false);
    const { proposalId, created, draft } = first.structuredContent;
    expect(created).toBe(true);
    expect(draft.plan.waves).toHaveLength(1);
    const copies = draft.plan.waves[0].taskIds as string[];
    expect(copies).toHaveLength(2);
    expect(copies).not.toContain(publication.request.snapshot.tasks[0]!.taskId);
    expect(draft.plan.dependencies).toContainEqual({ taskId: copies[1], dependsOnTaskIds: [copies[0]] });
    expect((await app.getScopedTask(slug, copies[0]!, 'owner')).task.fields.title).toBe('Original quest');
    expect(saveApp).toHaveBeenCalled();
    const retry = await call({ ...args, reviewStartedAt: 0 }); // a saved draft is found by key before the review is compared
    expect(retry.structuredContent).toMatchObject({ proposalId, created: false });
    expect(await app.getTaskPublication(slug, publication.id, 'owner')).toEqual(before);
  });

  it('refuses a plan without requested changes and a non-maintainer, creating nothing', async () => {
    const pending = await fixture(false);
    const owner = transport(pending.app);
    const refused = await owner.call({ projectSlug: slug, publicationId: pending.publication.id, reviewStartedAt: 0, title: 'Nope', requestKey: 'k1' });
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain('requested changes');
    expect(owner.saveApp).not.toHaveBeenCalled();
    const changes = await fixture();
    const member = transport(changes.app, 'member');
    expect((await member.call({ projectSlug: slug, publicationId: changes.publication.id, reviewStartedAt: changes.publication.review.startedAt, title: 'Nope', requestKey: 'k1' })).isError).toBe(true);
    expect((await member.call({ projectSlug: slug, publicationId: changes.publication.id, reviewStartedAt: changes.publication.review.startedAt, title: 'Nope', requestKey: 'bad key' })).isError).toBe(true);
    expect(member.saveApp).not.toHaveBeenCalled();
  });
});
