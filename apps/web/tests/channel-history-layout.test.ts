import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp } from '@multiplayer/server';
import ProjectLayout from '../app/p/[projectSlug]/layout';

const state = vi.hoisted(() => ({ app: null as unknown, actor: null as { id: string; displayName: string; username: string } | null }));
vi.mock('../lib/actor', () => ({ currentActor: async () => state.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app }));

describe('channel unread loading preserves project-shell access', () => {
  beforeEach(() => { vi.stubGlobal('React', React); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function fixture(visibility: 'PUBLIC' | 'PRIVATE') {
    const app = new MultiplayerApp();
    for (const id of ['owner', 'invitee']) await app.createSeedUser({ id, email: `${id}@layout.invalid`, username: `layout_${id}`, displayName: id, password: 'synthetic-layout-password' });
    const project = await app.createSeedProject('owner', { slug: 'layout-history', name: 'Project shell', tagline: '', descriptionMarkdown: '', visibility, kind: 'OPEN_SOURCE' });
    state.app = app;
    state.actor = { id: 'invitee', displayName: 'invitee', username: 'layout_invitee' };
    return { app, project };
  }

  it('lets a private invitee open the project shell without loading member-only unread state', async () => {
    const { app, project } = await fixture('PRIVATE');
    await app.inviteToProject('owner', project.id, 'invitee@layout.invalid', 'MEMBER');
    const workspace = await app.loadProjectWorkspace(project.slug, 'invitee');
    expect(workspace.project.id).toBe(project.id);
    expect(workspace.members.some(member => member.userId === 'invitee')).toBe(false);
    await expect(app.listChannelUnread(project.slug, 'invitee')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const unread = vi.spyOn(app, 'listChannelUnread');
    const layout = await ProjectLayout({ children: React.createElement('p', null, 'Project content'), params: Promise.resolve({ projectSlug: project.slug }) });
    expect(layout.props.children).toEqual(React.createElement('p', null, 'Project content'));
    expect(unread).not.toHaveBeenCalled();
  });

  it('loads exact unread counts once the invitation is accepted', async () => {
    const { app, project } = await fixture('PRIVATE');
    const invite = await app.inviteToProject('owner', project.id, 'invitee@layout.invalid', 'MEMBER');
    await app.acceptInvite('invitee', invite.token);
    const workspace = await app.loadProjectWorkspace(project.slug, 'invitee');
    const channel = workspace.channels[0]!;
    await app.postMessage('owner', channel.id, 'After acceptance', 'after-acceptance');
    const unread = vi.spyOn(app, 'listChannelUnread');
    const layout = await ProjectLayout({ children: null, params: Promise.resolve({ projectSlug: project.slug }) });
    expect(unread).toHaveBeenCalledExactlyOnceWith(project.slug, 'invitee');
    expect(layout.props.sidebar.props.channels.find((row: { id: string }) => row.id === channel.id)).toMatchObject({ unreadCount: 1 });
  });

  it('keeps anonymous and signed-in public nonmember navigation free of personal read queries', async () => {
    const { app, project } = await fixture('PUBLIC');
    const unread = vi.spyOn(app, 'listChannelUnread');
    for (const actor of [state.actor, null]) {
      state.actor = actor;
      await ProjectLayout({ children: null, params: Promise.resolve({ projectSlug: project.slug }) });
    }
    expect(unread).not.toHaveBeenCalled();
  });
});
