import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProjectNeedView } from '@multiplayer/server';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));

const { ProjectNeeds } = await import('../components/tanduna/ProjectNeeds');

const need: ProjectNeedView = {
  id: 'need_1',
  projectId: 'prj_1',
  revision: 1,
  status: 'OPEN',
  content: { kind: 'DEVELOPMENT', summary: 'Port the parser to WebAssembly', skills: ['rust'], destination: { kind: 'PROJECT' } },
  createdAt: 1,
  updatedAt: 1,
  destinationUrl: '/p/demo',
  destinationAvailable: true,
};

function render(canEdit: boolean) {
  return renderToStaticMarkup(
    createElement(ProjectNeeds, {
      slug: 'demo',
      actorId: 'usr_owner',
      canEdit,
      page: { items: [need], nextCursor: null },
      selected: null,
      status: 'OPEN',
      action: async () => ({ status: 'idle' }) as never,
    }),
  );
}

describe('project needs page order', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('lists saved needs before the editor and links down to it', () => {
    const html = render(true);
    const list = html.indexOf('Open needs');
    const row = html.indexOf('Port the parser to WebAssembly');
    const editor = html.indexOf('id="need-editor-title"');
    expect(list).toBeGreaterThan(-1);
    expect(row).toBeGreaterThan(list);
    expect(editor).toBeGreaterThan(row);
    expect(html).toContain('href="#need-editor-title"');
  });

  it('shows no editor or editor link to a reader', () => {
    const html = render(false);
    expect(html).not.toContain('need-editor-title');
  });
});
