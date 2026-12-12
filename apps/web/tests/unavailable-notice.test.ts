// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import NotFound from '../app/not-found';

vi.mock('../lib/actor', () => ({ currentActor: async () => null }));
vi.mock('../components/tanduna/Frame', () => ({ SiteFrame: ({ children }: { children: React.ReactNode }) => children }));

it('reveals the unavailable page when navigation began far down the notification list', async () => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const node = document.createElement('div');
  const root = createRoot(node);
  try {
    await act(async () => root.render(await NotFound()));
    expect(node.querySelector('h1')?.textContent).toBe('Page unavailable');
    expect(node.querySelector('a[href="/quests"]')?.textContent).toContain('Browse quests');
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  } finally {
    act(() => root.unmount());
    scroll.mockRestore();
    vi.unstubAllGlobals();
  }
});
