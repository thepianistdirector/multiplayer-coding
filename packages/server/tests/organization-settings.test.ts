import { beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
import type { Organization } from '../src/models.js';
const details = {
  name: '  Community Builders  ',
  description: 'First\r\n\n  Last  ',
  websiteUrl: 'HTTPS://EXAMPLE.TEST/community',
};
describe('organization metadata contract', () => {
  let app: TestApp, org: Organization;
  beforeEach(async () => {
    app = await createTestApp();
    for (const id of ['owner', 'member', 'admin', 'other'])
      await app.createSeedUser({
        id,
        username: 'org_' + id,
        email: id + '@organization.test',
        displayName: id,
        password: 'password123',
      });
    org = await app.createOrganization('owner', {
      slug: 'community-builders',
      name: 'Original name',
    });
    for (const [userId, role] of [
      ['member', 'ORG_MEMBER'],
      ['admin', 'ORG_ADMIN'],
    ] as const) {
      await ownerTestPool()!.query(
          'INSERT INTO org_members(organization_id,user_id,role) VALUES($1,$2,$3)',
          [org.id, userId, role],
        );
    }
  });
  it('persists exact text, canonical website and patch/clear semantics without changing organization identity', async () => {
    const project = await app.createSeedProject('owner', {
      name: 'Public work',
      slug: 'public-work',
      tagline: 'Local',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
      organizationId: org.id,
    });
    const members = await app.listOrganizationMembers(org.slug, 'owner');
    expect(org).toMatchObject({ description: '', websiteUrl: null });
    const saved = await app.updateOrganizationDetails('owner', org.slug, details);
    expect(saved).toEqual({ ...org, ...details, websiteUrl: 'https://example.test/community' });
    for (const viewer of ['owner', 'member', 'other', null])
      expect(await app.getOrganization(org.slug, viewer)).toEqual(saved);
    const name = await app.updateOrganizationDetails(
      'owner',
      org.slug,
      { name: 'New name' },
      { name: details.name },
    );
    expect(name).toEqual({ ...saved, name: 'New name' });
    expect(
      await app.updateOrganizationDetails(
        'owner',
        org.slug,
        { description: '', websiteUrl: null },
        { description: details.description, websiteUrl: details.websiteUrl },
      ),
    ).toEqual({ ...name, description: '', websiteUrl: null });
    expect(await app.listOrganizationProjects(org.id, 'owner')).toEqual([project]);
    expect((await app.listOrganizationMembers(org.slug, 'owner')).members).toEqual(members.members);
  });
  it('rejects ordinary members/admins and preserves missing/unreadable nonenumeration', async () => {
    for (const actor of ['member', 'admin'])
      await expect(
        app.updateOrganizationDetails(actor, org.slug, { name: 'Forbidden' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    for (const slug of [org.slug, 'missing-org'])
      await expect(
        app.updateOrganizationDetails('other', slug, { name: 'Hidden' }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      app.updateOrganizationDetails('', org.slug, { name: 'Anonymous' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await app.getOrganization(org.slug, 'owner')).toEqual(org);
  });
  it('validates a whole submitted patch before saving any field', async () => {
    for (const bad of [
      { slug: 'changed' },
      { id: 'foreign' },
      { billingAccountId: 'bad' },
      { role: 'ORG_OWNER' },
      { name: '' },
      { name: 'x'.repeat(101) },
      { description: 'x'.repeat(4001) },
      { description: null },
      { description: 'bad\0text' },
      { name: '\ud800' },
      { websiteUrl: 'javascript:alert(1)' },
      { websiteUrl: '//example.test' },
      { websiteUrl: 'https://user:password@example.test' },
      { websiteUrl: 'https://example.test/\npath' },
      { websiteUrl: '' },
      { websiteUrl: 'https://example.test/' + 'x'.repeat(2048) },
    ]) {
      await expect(
        app.updateOrganizationDetails('owner', org.slug, {
          name: 'Must not save',
          ...bad,
        } as never),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(await app.getOrganization(org.slug, 'owner')).toEqual(org);
    }
  });
  it('rejects stale same-field baselines but permits independent concurrent patches', async () => {
    await Promise.all([
      app.updateOrganizationDetails(
        'owner',
        org.slug,
        { description: 'Concurrent description' },
        { description: '' },
      ),
      app.updateOrganizationDetails(
        'owner',
        org.slug,
        { websiteUrl: 'https://example.test' },
        { websiteUrl: null },
      ),
    ]);
    expect(await app.getOrganization(org.slug, 'owner')).toEqual({
      ...org,
      description: 'Concurrent description',
      websiteUrl: 'https://example.test/',
    });
    const races = await Promise.allSettled([
      app.updateOrganizationDetails('owner', org.slug, { name: 'One' }, { name: org.name }),
      app.updateOrganizationDetails('owner', org.slug, { name: 'Two' }, { name: org.name }),
    ]);
    expect(races.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(races.filter((x) => x.status === 'rejected')).toMatchObject([
      { reason: { code: 'CONFLICT' } },
    ]);
    const current = await app.getOrganization(org.slug, 'owner');
    await expect(
      app.updateOrganizationDetails(
        'owner',
        org.slug,
        { name: 'Stale', description: 'Also stale' },
        { name: org.name, description: current.description },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await app.getOrganization(org.slug, 'owner')).toEqual(current);
  });
  it('requires expected keys to exactly match edited fields', async () => {
    for (const expected of [
      {},
      { name: org.name, description: '' },
      { name: 4 },
      { name: org.name, id: org.id },
      null,
    ])
      await expect(
        app.updateOrganizationDetails('owner', org.slug, { name: 'No write' }, expected as never),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await app.updateOrganizationDetails('owner', org.slug, {})).toEqual(org);
    expect(await app.getOrganization(org.slug, 'owner')).toEqual(org);
  });
  it('permits repairing empty and overlong legacy names without relaxing submitted bounds', async () => {
    for (const name of ['', 'x'.repeat(101)]) {
      await ownerTestPool()!.query('UPDATE organizations SET name=$1 WHERE id=$2', [
          name,
          org.id,
        ]);
      expect(
        await app.updateOrganizationDetails('owner', org.slug, { name: 'Repaired' }, { name }),
      ).toMatchObject({ name: 'Repaired' });
    }
  });
});
