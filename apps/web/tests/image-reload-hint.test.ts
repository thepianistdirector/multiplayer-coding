import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ProjectImageEditor } from '../components/tanduna/ProjectImageEditor';

describe('image editor reload hint', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('describes the reload button in one short line', () => {
    const html = renderToStaticMarkup(createElement(ProjectImageEditor, { value: [], onChange: () => {} }));
    const hint = html.match(/<p id="media-reload-hint"[^>]*>([^<]*)<\/p>/)?.[1] ?? '';
    expect(html).toContain('aria-describedby="media-reload-hint"');
    expect(hint).toBe('Finds uploads that are not attached yet, for example after a reload.');
    expect(hint.length).toBeLessThanOrEqual(80);
  });
});
