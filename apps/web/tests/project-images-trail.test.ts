import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ProjectImagesPresentation } from '../components/tanduna/ProjectImagesPresentation';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

it('links the project in the images trail and keeps the page at the workspace width', () => {
  const html = renderToStaticMarkup(
    React.createElement(ProjectImagesPresentation, {
      project: { slug: 'neon-colony', name: 'Neon Colony' },
      images: [],
      canEdit: false,
    }),
  );
  expect(html).toMatch(/<a[^>]*href="\/projects\/neon-colony"[^>]*>Neon Colony</);
  expect(html).toContain('class="td-content td-content-wide"');
});
