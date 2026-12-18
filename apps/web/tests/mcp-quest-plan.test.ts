import type { TaskRevisionFields } from '@multiplayer/domain';
import type { User } from '@multiplayer/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectTestRepository, createTestApp, testQuery } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { loadHumanRoadmap } from '../lib/human-roadmap';
import { docsFullMarkdown } from '../lib/docs-reference';

const slug = 'quest-plan';
const fields: TaskRevisionFields = {
  title: 'Quest', goal: 'Ship the feature', body: 'The original contract', acceptanceCriteria: ['Demonstrate it'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: [],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
};
const wave = { action: 'add', key: 'new:launch', name: 'Launch', startsOn: '2027-01-15', endsOn: '2027-02-25' };

async function setup() {
  const app = await createTestApp();
  for (const id of ['founder', 'guest', 'platform', 'organization'])
    await app.createSeedUser({ id, email: id + '@local.test', username: 'plan_' + id, displayName: id, password: 'local-password', isPlatformAdmin: id === 'platform' });
  const project = await app.createSeedProject('founder', {
    name: 'Quest plan', slug, tagline: 'Local fixture', descriptionMarkdown: 'Project', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
  });
  await connectTestRepository(project.id, 'founder');
  const a = await app.createTask('founder', project.id, { ...fields, title: 'Foundation' }, { publish: true });
  const b = await app.createTask('founder', project.id, { ...fields, title: 'Delivery' }, { publish: true });
  const save = vi.fn(async () => {});
  const rpc = async (who: string, method: string, params: object) => {
    const { POST } = createTandunaMcpHandlers({ getApp: async () => app, saveApp: save, resolveActor: async () => ({ id: who }) as User });
    const response = await POST(new Request('https://tanduna.test/api/mcp', { method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'test', method, params }) }));
    expect(response.status).toBe(200);
    return (await response.json()).result;
  };
  const call = (name: string, args: object, actor = 'founder') =>
    rpc(actor, 'tools/call', { name: 'tanduna.' + name, arguments: { projectSlug: slug, ...args } });
  const read = (questPlan: object = {}) => call('projects.get', { questPlan });
  const edits = { waves: [wave], quests: [{ questId: b.id, waveKey: wave.key, dependsOnQuestIds: [a.id] }] };
  return { rpc, read, call, save, edits, app, project, a, b };
}

const setWrites = (enabled: boolean) => testQuery('UPDATE quest_plan_release SET enabled=$1', [enabled]);
afterEach(async () => {
  await setWrites(false);
});

describe('project quest plan via authenticated MCP', () => {
  it('advertises exactly twelve tools with a read-only preview and a bound change', async () => {
    const { rpc, call } = await setup();
    const { tools } = await rpc('founder', 'tools/list', {});
    expect(tools).toHaveLength(12);
    const tool = (op: string) => tools.find((t: { name: string }) => t.name === 'tanduna.projects.' + op);
    expect(tool('get').annotations.readOnlyHint).toBe(true);
    // The hosted connector rejected a valid preview as matching both branches of the former oneOf.
    const plan = tool('get').inputSchema.properties.questPlan;
    expect(plan).not.toHaveProperty('oneOf');
    expect(plan.anyOf[0].properties).not.toHaveProperty('edits');
    expect(plan.anyOf[0].additionalProperties).toBe(false);
    expect(plan.anyOf[1]).toMatchObject({ required: ['expectedVersion', 'edits'], maxProperties: 2 });
    expect(plan).toMatchObject({ type: 'object', additionalProperties: false,
      properties: { expectedVersion: { type: 'string' }, limit: { type: 'integer' }, offset: { type: 'integer' } } });
    expect(plan.properties.edits.properties.quests.items.properties)
      .toMatchObject({ dependsOnQuestIds: { type: 'array' }, waveKey: { anyOf: expect.any(Array) } });
    expect(tool('update').inputSchema.properties.questPlan.required).toEqual(['expectedVersion', 'edits', 'previewDigest']);
    expect(tool('update').annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(docsFullMarkdown()).toContain('previewDigest');
    const current = (await call('projects.get', {})).structuredContent;
    expect(current.capabilities.questPlan).toEqual({ canPreview: true, canSave: false });
    expect(current).not.toHaveProperty('questPlan');
  });

  it('previews, saves once and projects the same state onto the board, card, brief and public roadmap', async () => {
    const { app, project, read, edits, call, save, a, b } = await setup();
    const first = (await read({ limit: 1 })).structuredContent.questPlan;
    expect(first).toMatchObject({ nextOffset: 1, totalQuests: 2, waves: [] });
    const expectedVersion = first.version;
    const last = (await read({ expectedVersion, offset: 1, limit: 1 })).structuredContent.questPlan;
    expect(last.nextOffset).toBeNull();
    expect([first.quests[0].questId, last.quests[0].questId].sort()).toEqual([a.id, b.id].sort());
    const preview = (await read({ expectedVersion, edits })).structuredContent.questPlan;
    expect(preview.changes.quests[b.id].after).toMatchObject({ available: false, waveKey: wave.key });
    const questPlan = { expectedVersion, edits, previewDigest: preview.digest };
    expect((await call('projects.update', { questPlan })).structuredContent.error.code).toBe('INVALID_STATE');
    await setWrites(true);
    expect((await call('projects.update', { questPlan, story: {} })).isError).toBe(true);
    expect((await call('projects.update', { questPlan: { ...questPlan, previewDigest: '0'.repeat(64) } })).structuredContent.error.code).toBe('CONFLICT');
    expect(save).not.toHaveBeenCalled();
    const result = await call('projects.update', { questPlan });
    expect(result.isError).toBe(false);
    const saved = result.structuredContent.questPlan;
    expect(saved).toMatchObject({ verified: true, digest: preview.digest, changes: preview.changes });
    expect(save).toHaveBeenCalledTimes(1);
    const stale = (await call('projects.update', { questPlan })).structuredContent.error;
    expect(stale).toMatchObject({ code: 'CONFLICT', nextTool: 'tanduna.projects.get' });
    expect((await read({ expectedVersion, offset: 1 })).structuredContent.error.code).toBe('CONFLICT');
    expect((await read()).structuredContent.questPlan.version).toBe(saved.version);
    const item = (await call('quests.get', { questId: b.id })).structuredContent;
    expect(item.quest).toMatchObject({ revision: 1, status: 'READY', available: false, fields: b.fields, claim: null });
    expect(item.brief).toContain('1. Launch');
    expect(item.brief).toContain(a.id);
    expect((await app.listProjectTaskPage(slug, null, { available: true })).tasks.map((q) => q.id)).toEqual([a.id]);
    const view = await app.getScopedTaskView(slug, b.id, null);
    expect(view.task.publication).toMatchObject({ wave: { name: 'Launch', position: 1, startsOn: wave.startsOn }, dependsOnTaskIds: [a.id] });
    const overview = await app.listPublicProjectOverview(slug, null);
    expect(overview.availableTaskIds).toEqual([a.id]);
    const { plans } = await loadHumanRoadmap(app, slug, null, (fn) => fn(), overview);
    expect(plans[0]?.header.waves[0]).toMatchObject({ name: 'Launch', startsOn: wave.startsOn, progress: { total: 1 } });
    expect(plans[0]?.quests.find((t) => t.taskId === b.id)?.waveId).toBe(wave.key);
    const [card] = await app.listPublicProjectCards([project.id]);
    expect(card?.available).toBe(1);
    expect(card?.progress.waves).toEqual({ done: 0, total: 1 });
    expect(card?.progress).toEqual(await app.getProjectProgress(slug, null));
    await expect(app.claimTask('founder', b.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(save).toHaveBeenCalledTimes(1);
    await setWrites(false);
    expect((await read()).structuredContent.questPlan.version).toBe(saved.version);
    expect((await app.getScopedTask(slug, b.id, null)).available).toBe(false);
  });

  it('excludes indirect roles, invalid inputs and changed work, and supports readback after a lost answer', async () => {
    const { app, project, read, edits, call, save, a } = await setup();
    const org = await app.createOrganization('founder', { name: 'Test org', slug: 'test-org' });
    await testQuery("INSERT INTO org_members(organization_id,user_id,role) VALUES ($1,'organization','ORG_ADMIN')", [org.id]);
    await testQuery('UPDATE projects SET organization_id=$1 WHERE id=$2', [org.id, project.id]);
    await setWrites(true);
    for (const who of ['guest', 'platform', 'organization']) {
      const permissions = (await call('projects.get', {}, who)).structuredContent.capabilities.questPlan;
      expect(permissions).toEqual({ canPreview: false, canSave: false });
      expect((await call('projects.get', { questPlan: {} }, who)).structuredContent.error.code).toBe('FORBIDDEN');
    }
    const expectedVersion = (await read()).structuredContent.questPlan.version;
    for (const invalid of [{ edits }, { offset: 1 }, { expectedVersion, edits, offset: 1 }, { expectedVersion, edits, limit: 10 }, { limit: 101 },
      { expectedVersion, edits: { force: true } }, { expectedVersion, edits: { quests: [{ questId: a.id, fields }] } },
      { expectedVersion, edits: { waves: [{ ...wave, key: 'new:bad', name: '' }] } }])
      expect((await read(invalid)).structuredContent.error.code).toBe('INVALID_INPUT');
    const request = { expectedVersion, edits };
    const preview = (await read(request)).structuredContent.questPlan;
    await app.claimTask('founder', a.id);
    expect((await call('projects.update', { questPlan: { ...request, previewDigest: preview.digest } })).structuredContent.error.code).toBe('CONFLICT');
    const next = { expectedVersion: (await read()).structuredContent.questPlan.version, edits };
    const retry = (await read(next)).structuredContent.questPlan;
    save.mockRejectedValueOnce(new Error('simulated delivery failure'));
    const lost = await call('projects.update', { questPlan: { ...next, previewDigest: retry.digest } });
    expect(lost.structuredContent.error.code).toBe('OUTCOME_UNKNOWN');
    expect((await read()).structuredContent.questPlan.waves[0].name).toBe('Launch');
    expect(save).toHaveBeenCalledTimes(1);
  });
});
