// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { RoadmapEditor } from '../components/tanduna/RoadmapEditor';

it.each(['conflict', 'unknown'] as const)('can check the saved version without losing the draft after a %s result', async (status) => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  const button = (label: string) => [...el.querySelectorAll('button')].find((node) => node.textContent?.trim() === label)!;
  try {
    const initial = { roadmap: { vision: 'The baseline', horizons: [], quarters: [] }, updatedAt: 13 };
    const save = vi.fn(async () => ({ status }));
    await act(async () => root.render(createElement(RoadmapEditor, { name: 'Chart', slug: 'chart', initial, save })));
    const field = el.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Keep this edit');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button('Preview roadmap').click());
    await act(async () => button('Save roadmap').click());
    expect(save).toHaveBeenCalledWith(13, { ...initial.roadmap, vision: 'Keep this edit' });
    const check = el.querySelector('[role="alert"] a[target="_blank"]');
    expect(check?.getAttribute('href')).toBe('/projects/chart');
    expect(check?.getAttribute('rel')).toContain('noopener');
    expect(button('Save roadmap').disabled).toBe(true);
    expect(button('Download JSON').disabled).toBe(false);
    expect(el.textContent).toContain('Keep this edit');
  } finally {
    act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  }
});
