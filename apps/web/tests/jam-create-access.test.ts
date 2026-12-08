import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp, type User } from '@multiplayer/server';
import NewJam from '../app/app/jams/new/page';
import { createJamAction } from '../app/app/jams/new/actions';
import { JamCreateForm } from '../components/tanduna/JamCreateForm';

const state = vi.hoisted(() => ({ app: null as unknown, actor: null as unknown, save: vi.fn() }));
vi.mock('../lib/actor', () => ({ requireActor: async () => state.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app, saveApp: async () => state.save() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw Object.assign(new Error(path), { digest: 'NEXT_REDIRECT' }); } }));

function hasBrowseJamsAction(node: React.ReactNode): boolean {
  if (!React.isValidElement<{ children?: React.ReactNode; href?: string }>(node)) return false;
  if (node.props.href === '/jams' && node.props.children === 'Browse build jams') return true;
  return React.Children.toArray(node.props.children).some(hasBrowseJamsAction);
}

function containsCreateForm(node: React.ReactNode): boolean {
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return false;
  return node.type === JamCreateForm || React.Children.toArray(node.props.children).some(containsCreateForm);
}

describe('Build Jam creation authority and recovery', () => {
  let app: MultiplayerApp;
  beforeEach(() => { vi.stubGlobal('React', React); app = new MultiplayerApp(); state.app = app; state.save.mockReset(); });

  it.each([
    { isJamHost: true, isPlatformAdmin: false, allowed: true },
    { isJamHost: false, isPlatformAdmin: true, allowed: true },
    { isJamHost: false, isPlatformAdmin: false, allowed: false },
  ])('matches backend host authority for $isJamHost/$isPlatformAdmin', async ({ isJamHost, isPlatformAdmin, allowed }) => {
    state.actor = await app.createSeedUser({ id: 'actor', username: 'jam_actor', displayName: 'Actor', email: 'actor@local.test', password: 'password123', isJamHost, isPlatformAdmin });
    const page = await NewJam();
    expect(containsCreateForm(page)).toBe(allowed);
    // Someone who cannot create a jam gets the way to the existing ones, not a dead end.
    expect(hasBrowseJamsAction(page)).toBe(!allowed);
  });

  it('keeps a draft when host permission is removed before submitting instead of converting denial to 404', async () => {
    const actor: User = await app.createSeedUser({ id: 'actor', username: 'jam_actor', displayName: 'Actor', email: 'actor@local.test', password: 'password123', isJamHost: true });
    state.actor = actor;
    expect(containsCreateForm(await NewJam())).toBe(true);
    app.db.users.find((user) => user.id === actor.id)!.isJamHost = false;
    const data = new FormData(); data.set('name', 'Draft jam'); data.set('slug', 'draft-jam'); data.set('description', 'Preserve this useful description.');
    const result = await createJamAction({ status: 'idle' }, data);
    expect(result).toMatchObject({ status: 'rejected', reason: 'forbidden', values: { name: 'Draft jam', slug: 'draft-jam', description: 'Preserve this useful description.' } });
    expect(app.db.jams).toHaveLength(0);
    expect(state.save).not.toHaveBeenCalled();
  });
});
