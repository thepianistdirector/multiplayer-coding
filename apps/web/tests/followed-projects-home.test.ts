import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Project } from '@multiplayer/server';
import { FollowedProjects } from '../components/tanduna/FollowedProjects';

const project: Project = {
  id: 'saved-project', ownerUserId: 'owner', organizationId: null,
  name: 'Saved public project', slug: 'saved-public-project', tagline: 'Saved tagline', descriptionMarkdown: 'Saved description',
  visibility: 'PUBLIC', kind: 'OPEN_SOURCE', status: 'ACTIVE', licenseSpdx: 'MIT', coverObjectKey: null,
  category: 'tools', createdAt: 1, archivedAt: null,
};
describe('ordinary followed projects home', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  it('renders saved project rows pointing to their public project page', () => {
    const html = renderToStaticMarkup(createElement(FollowedProjects, { projects: [project] }));
    expect(html).toContain('Followed projects');
    expect(html).toContain('Saved public project');
    expect(html).toContain('Saved tagline');
    expect(html).toContain('href="/projects/saved-public-project"');
    expect(html).not.toContain('href="/p/saved-public-project"');
    expect(html).not.toContain('updates');
    expect(html).not.toContain('activity');
    // Explore lives in the Home location bar; the group header does not repeat it.
    expect(html).not.toContain('href="/explore"');
  });
  it('explains how to populate an empty saved-follow list and links to Explore', () => {
    const html = renderToStaticMarkup(createElement(FollowedProjects, { projects: [] }));
    expect(html).toContain('No followed public projects to show.');
    expect(html).toContain('Follow a public project to keep it here.');
    expect(html).toContain('href="/explore"');
    expect(html).not.toContain('Saved public project');
  });
});
