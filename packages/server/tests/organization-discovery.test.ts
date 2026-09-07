import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

describe('personal organization discovery', () => {
  it('finds newly created empty organizations for their owner and members, without listing other organizations', async () => {
    const app = await createTestApp();
    for (const id of ['owner', 'member', 'other', 'admin']) {
      await app.createSeedUser({ id, username: `org_${id}`, email: `${id}@org-qa.local.test`, displayName: id, password: 'password123', isPlatformAdmin: id === 'admin' });
    }
    expect(await app.listActorOrganizations('owner')).toEqual([]);
    const later = await app.createOrganization('owner', { slug: 'zebra-team', name: 'Zebra team' });
    const earlier = await app.createOrganization('owner', { slug: 'alpha-team', name: 'Alpha team' });
    await app.createOrganization('other', { slug: 'private-other', name: 'Other private group' });
    if (app instanceof MultiplayerApp) app.db.organizationMembers.push({ organizationId: earlier.id, userId: 'member', role: 'ORG_MEMBER' });
    else await ownerTestPool()!.query("INSERT INTO org_members(organization_id, user_id, role) VALUES($1, 'member', 'ORG_MEMBER')", [earlier.id]);
    const summary = ({ id, slug, name }: typeof earlier) => ({ id, slug, name });
    expect(await app.listActorOrganizations('owner')).toEqual([summary(earlier), summary(later)]);
    expect(await app.listActorOrganizations('member')).toEqual([summary(earlier)]);
    expect(await app.listActorOrganizations('admin')).toEqual([]);
    expect(await app.listActorOrganizations('missing')).toEqual([]);
    expect(await app.listOrganizationProjects(earlier.id, 'owner')).toEqual([]);
    await app.updateOrganizationDetails('owner', earlier.slug, { name: 'Renamed team' }, { name: earlier.name });
    expect((await app.listActorOrganizations('member'))[0]?.name).toBe('Renamed team');
    if (app instanceof MultiplayerApp) app.db.organizationMembers = app.db.organizationMembers.filter((member) => member.userId !== 'member');
    else await ownerTestPool()!.query("DELETE FROM org_members WHERE user_id = 'member'");
    expect(await app.listActorOrganizations('member')).toEqual([]);
  });
});
