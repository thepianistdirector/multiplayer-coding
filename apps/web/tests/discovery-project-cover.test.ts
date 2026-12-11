// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiscoveryProjectCover } from '../components/tanduna/DiscoveryProjectCover';
import type { ProjectMedia } from '../lib/project-media-form';

const media: ProjectMedia = {
  id: 'pmed_card', projectId: 'project', position: 0, createdAt: 1, expiresAt: null, contentType: 'image/png',
  altText: 'A chart of the night sky', caption: 'First map', byteSize: 1_500_000, isReference: true,
};
const cover = (priority = false) => createElement(DiscoveryProjectCover, { media, priority, showCaption: true, fallback: 'SK' });
const url = '/api/v1/project-media/pmed_card';
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('reserves the distant cover without requesting it until it approaches, then keeps the failure fallback', async () => {
  let enter: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    disconnect = disconnect;
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      enter = () => callback([{ isIntersecting: true }]);
    }
    observe(element: Element) { expect(element.isConnected).toBe(true); }
  });
  await act(async () => root.render(cover()));
  expect(container.querySelector('img[src]')).toBeNull();
  expect(container.textContent).toContain('First map');
  expect(container.textContent).toContain('Concept reference');
  await act(async () => enter());
  const image = container.querySelector('img')!;
  expect(image.getAttribute('src')).toBe(url);
  expect(image.alt).toBe(media.altText);
  expect(disconnect).toHaveBeenCalled();
  await act(async () => image.dispatchEvent(new Event('error')));
  expect(container.textContent).toContain('SK');
  expect(container.textContent).toContain('Cover image unavailable');
});

it('keeps the first cover in the HTML and supports both no script and no observer', async () => {
  const eager = renderToStaticMarkup(cover(true));
  expect(eager).toContain(`src="${url}"`);
  expect(eager).toContain('loading="eager"');
  expect(eager).not.toContain('<noscript>');
  const lazy = renderToStaticMarkup(cover());
  const fallback = lazy.match(/<noscript>([\s\S]+?)<\/noscript>/)?.[1];
  expect(fallback).toContain(`src="${url}"`);
  expect(fallback).toContain(`alt="${media.altText}"`);
  vi.stubGlobal('IntersectionObserver', undefined);
  await act(async () => root.render(cover()));
  expect(container.querySelector('img')?.getAttribute('src')).toBe(url);
});
