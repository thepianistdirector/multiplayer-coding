import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/actor', () => ({
  requireActor: async () => ({ id: 'u1', displayName: 'Bob', username: 'bob', isJamHost: false }),
}));
vi.mock('../lib/app-instance', () => ({ getApp: async () => ({}) }));
vi.mock('../lib/scoped', () => ({ listActorProjects: async () => [] }));
vi.mock('../app/app/organizations/new/actions', () => ({ createOrganizationAction: async () => ({ status: 'idle' }) }));

describe('new organization page', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('says once, beside the create button, that the creator becomes the owner', async () => {
    const { default: NewOrganization } = await import('../app/app/organizations/new/page');
    const html = renderToStaticMarkup(await NewOrganization());
    expect(html.match(/You become the (organization )?owner/g)).toHaveLength(1);
    expect(html).toContain('You become the owner. Projects and members can then share this identity.');
  });
});
