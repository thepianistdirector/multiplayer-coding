import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ProjectLayout from '../app/projects/[projectSlug]/work-layout';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';

const state = vi.hoisted(() => ({ app: null as unknown, actor: null as { id: string; displayName: string; username: string } | null }));
vi.mock('../lib/actor', () => ({ currentActor: async () => state.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => state.app }));

describe('project shell access', () => {
  beforeEach(() => { vi.stubGlobal('React', React); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function fixture(visibility: 'PUBLIC' | 'PRIVATE') {
    const app = await createTestApp();
    for (const id of ['owner', 'invitee']) await app.createSeedUser({ id, email: `${id}@layout.invalid`, username: `layout_${id}`, displayName: id, password: 'synthetic-layout-password' });
    const project = await app.createSeedProject('owner', { slug: 'layout-shell', name: 'Project shell', tagline: '', descriptionMarkdown: '', visibility, kind: 'OPEN_SOURCE' });
    state.app = app;
    state.actor = { id: 'invitee', displayName: 'invitee', username: 'layout_invitee' };
    return { app, project };
  }
  const content = React.createElement('p', null, 'Project content');

  it('lets a private invitee open the project shell before accepting', async () => {
    const { app, project } = await fixture('PRIVATE');
    await app.inviteToProject('owner', project.id, 'invitee@layout.invalid', 'MEMBER');
    const layout = await ProjectLayout({ children: content, params: Promise.resolve({ projectSlug: project.slug }) });
    expect(layout.props.children).toEqual(content);
  });

  it('opens a public project for anonymous and signed-in nonmembers', async () => {
    const { project } = await fixture('PUBLIC');
    for (const actor of [state.actor, null]) {
      state.actor = actor;
      const layout = await ProjectLayout({ children: content, params: Promise.resolve({ projectSlug: project.slug }) });
      expect(layout.props.children).toEqual(content);
    }
  });
});
