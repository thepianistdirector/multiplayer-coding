import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, type User } from '@multiplayer/server';
import { createOrganizationAction } from '../app/app/organizations/new/actions';
import { OrganizationCreateForm } from '../components/tanduna/OrganizationCreateForm';
import type { OrganizationFormState } from '../lib/organization-form';

const state = vi.hoisted(() => ({ app: null as unknown, actor: null as unknown, persist: vi.fn(async () => {}), form: { status: 'idle' } as OrganizationFormState }));
vi.mock('../lib/actor', () => ({ requireActor: async () => state.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app, saveApp: async () => state.persist() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw Object.assign(new Error(path), { digest: 'NEXT_REDIRECT' }); } }));
vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(), useActionState: () => [state.form, () => {}, false] }));

const values = { name: '  Community Lab  ', slug: 'community-lab' };
function form() { const data = new FormData(); data.set('name', values.name); data.set('slug', values.slug); return data; }
async function user(app: MultiplayerApp, id: string): Promise<User> {
  return app.createSeedUser({ id, email: `${id}@local.test`, username: id, displayName: id, password: 'password123' });
}

describe('organization creation after an uncertain response', () => {
  let app: MultiplayerApp;
  beforeEach(async () => {
    vi.stubGlobal('React', React);
    app = new MultiplayerApp(); state.app = app; state.actor = await user(app, 'creator');
    state.persist.mockReset().mockResolvedValue(undefined); state.form = { status: 'idle' };
  });

  it('recovers the owned saved organization after a committed response is lost without duplicating it', async () => {
    await expect(createOrganizationAction({ status: 'idle' }, form())).rejects.toThrow('/o/community-lab');
    expect(state.persist).toHaveBeenCalledOnce();
    const saved = await app.getOrganization(values.slug, 'creator');
    const outcome = await createOrganizationAction({ status: 'idle' }, form());
    expect(outcome).toEqual({ status: 'rejected', reason: 'conflict', message: 'An organization you own already uses this address.', values, existingOrganization: { slug: values.slug, name: 'Community Lab' } });
    expect((await app.getOrganization(values.slug, 'creator')).id).toBe(saved.id);
    expect(app.db.organizations).toHaveLength(1);
    expect((await app.listOrganizationMembers(values.slug, 'creator')).members).toMatchObject([{ userId: 'creator', role: 'ORG_OWNER' }]);
    state.form = outcome;
    const html = renderToStaticMarkup(createElement(OrganizationCreateForm, { action: createOrganizationAction }));
    expect(html).toContain('href="/o/community-lab"');
    expect(html).toContain('Open Community Lab');
    expect(html).toContain('value="  Community Lab  "');
    expect(html).not.toContain('Nothing was created');
  });

  it('does not expose another owner’s organization as the result of this attempt', async () => {
    const other = await user(app, 'other_owner');
    await app.createOrganization(other.id, { name: 'Private other organization', slug: values.slug });
    const outcome = await createOrganizationAction({ status: 'idle' }, form());
    expect(outcome).toMatchObject({ status: 'rejected', reason: 'conflict', values });
    expect(outcome).not.toHaveProperty('existingOrganization');
    expect(JSON.stringify(outcome)).not.toContain('Private other organization');
    expect(state.persist).not.toHaveBeenCalled();
    state.form = outcome;
    const html = renderToStaticMarkup(createElement(OrganizationCreateForm, { action: createOrganizationAction }));
    expect(html).not.toContain('href="/o/community-lab"');
    expect(html).not.toContain('Nothing was created');
  });

  it('only offers recovery to the owner, even when another role can read the organization', async () => {
    const other = await user(app, 'other_owner');
    const org = await app.createOrganization(other.id, { name: 'Shared organization', slug: values.slug });
    app.db.organizationMembers.push({ organizationId: org.id, userId: 'creator', role: 'ORG_MEMBER' });
    expect(await app.getOrganization(values.slug, 'creator')).toMatchObject({ id: org.id });
    const outcome = await createOrganizationAction({ status: 'idle' }, form());
    expect(outcome).toMatchObject({ status: 'rejected', reason: 'conflict' });
    expect(outcome).not.toHaveProperty('existingOrganization');
    expect(state.persist).not.toHaveBeenCalled();
  });

  it('does not claim a recovery when its scoped read or persistence failed', async () => {
    await app.createOrganization('creator', { name: 'Community Lab', slug: values.slug });
    const read = vi.spyOn(app, 'listOrganizationMembers').mockRejectedValueOnce(new Error('Read unavailable'));
    await expect(createOrganizationAction({ status: 'idle' }, form())).rejects.toThrow('Read unavailable');
    expect(state.persist).not.toHaveBeenCalled();
    read.mockRestore();
    state.persist.mockRejectedValueOnce(new Error('Save unavailable'));
    await expect(createOrganizationAction({ status: 'idle' }, form())).rejects.toThrow('Save unavailable');
  });
});
