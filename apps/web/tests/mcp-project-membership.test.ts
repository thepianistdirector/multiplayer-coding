import { describe, expect, it, vi } from 'vitest';
import { PROJECT_ROLES, type ProjectRole } from '@multiplayer/domain';
import type { User } from '@multiplayer/server';
import { createTestApp, testQuery, type TestApp } from '../../../packages/server/tests/helpers/test-app';
import { createTandunaMcpHandlers } from '../lib/mcp-handler';
import { docsFullMarkdown } from '../lib/docs-reference';

async function fixture() {
  const app = await createTestApp();
  for (const id of ['founder', 'founder_handle', 'administrator', 'org_admin']) {
    await app.createSeedUser({
      id, email: `${id}@roles.test`, username: id === 'founder' ? 'founder_handle' : `member_${id}`,
      displayName: 'Team member', password: 'password123', isPlatformAdmin: id === 'administrator',
    });
  }
  const project = await app.createSeedProject('founder', {
    name: 'Atlas', slug: 'atlas', tagline: 'A map', descriptionMarkdown: 'Read the map.', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
  });
  return { app, project };
}

async function read(app: TestApp, userId: string | null, projectSlug = 'atlas') {
  const saveApp = vi.fn();
  const { POST } = createTandunaMcpHandlers({
    getApp: async () => app,
    saveApp,
    resolveActor: async () => userId === null ? null : ({ id: userId }) as User,
  });
  const response = await POST(new Request('https://tanduna.test/api/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ id: 'direct-role', jsonrpc: '2.0', method: 'tools/call',
      params: { name: 'tanduna.projects.get', arguments: { projectSlug } } }),
  }));
  expect(saveApp).not.toHaveBeenCalled();
  return response;
}

async function membership(app: TestApp, userId: string) {
  const response = await read(app, userId);
  expect(response.status).toBe(200);
  const { result } = await response.json();
  expect(result.isError).toBe(false);
  expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  return result.structuredContent.membershipRole;
}

describe('direct project membership through MCP', () => {
  it('matches internal identity only and reflects a join and a guarded removal on the next read', async () => {
    const { app, project } = await fixture();
    expect(await membership(app, 'founder')).toBe('OWNER');
    // The caller ID equals the owner's username. Both display names also match.
    expect(await membership(app, 'founder_handle')).toBeNull();
    await app.joinCommunity('founder_handle', project.id);
    expect(await membership(app, 'founder_handle')).toBe('MEMBER');
    const { token } = await app.signIn('founder_handle@roles.test', 'password123');
    await app.removeMember(token, project.id, 'founder_handle');
    expect(await membership(app, 'founder_handle')).toBeNull();
  });

  it('does not infer direct membership from platform, invitation or organization access', async () => {
    const { app, project } = await fixture();
    expect(await membership(app, 'administrator')).toBeNull();
    await app.inviteToProject('founder', project.id, 'founder_handle@roles.test', 'MEMBER');
    expect(await membership(app, 'founder_handle')).toBeNull();
    const org = await app.createOrganization('founder', { name: 'Map team', slug: 'map-team' });
    await testQuery("INSERT INTO org_members(organization_id,user_id,role) VALUES ($1,'org_admin','ORG_ADMIN')", [org.id]);
    await testQuery('UPDATE projects SET organization_id=$1 WHERE id=$2', [org.id, project.id]);
    expect(await membership(app, 'org_admin')).toBeNull();
  });

  it('uses the returned roster even when the project identifies its owner separately', async () => {
    const { app } = await fixture();
    const workspace = await app.loadProjectWorkspace('atlas', 'founder');
    const reads = vi.spyOn(app, 'loadProjectWorkspace').mockResolvedValueOnce({ ...workspace, members: [] });
    expect(await membership(app, 'founder')).toBeNull();
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('reports only domain roles when a roster is returned', async () => {
    const { app } = await fixture();
    const workspace = await app.loadProjectWorkspace('atlas', 'founder');
    const reads = vi.spyOn(app, 'loadProjectWorkspace');
    for (const role of [...PROJECT_ROLES, 'UNKNOWN']) {
      reads.mockResolvedValueOnce({ ...workspace, members: workspace.members.map((member) => ({ ...member, role: role as ProjectRole })) });
      expect(await membership(app, 'founder')).toBe(role === 'UNKNOWN' ? null : role);
    }
  });

  it('keeps absent and inaccessible results identical and does not answer anonymous calls', async () => {
    const { app, project } = await fixture();
    await testQuery("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [project.id]);
    const unavailable = await (await read(app, 'founder_handle')).text();
    expect(unavailable).toBe(await (await read(app, 'founder_handle', 'missing-project')).text());
    expect(JSON.parse(unavailable).result.structuredContent.error.code).toBe('NOT_FOUND');
    expect(unavailable).not.toContain('membershipRole');
    expect((await read(app, null)).status).toBe(401);
  });

  it('explains the role without promising write access', () => {
    const reference = docsFullMarkdown().split('### tanduna.projects.get\n')[1]?.split('### ')[0];
    expect(reference).toMatch(/membershipRole.{0,130}direct.{0,140}write/i);
    for (const role of PROJECT_ROLES) expect(reference).toContain(role);
  });
});
