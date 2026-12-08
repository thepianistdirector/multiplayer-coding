// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';

/*
 * The landing's contributor / maintainer switch must work in the browser, not only
 * in the server markup: a click or an arrow key changes the visible benefits.
 */

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal('React', React);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(LandingPresentation, {
        viewer: null,
        campaigns: [],
        state: 'example',
        presentation: null,
        totals: { projects: 0, tasks: 0, decisions: 0 },
      }),
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function tab(name: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((button) => button.textContent === name);
  if (!found) throw new Error(`no tab ${name}`);
  return found;
}

function panelFor(button: HTMLButtonElement): HTMLElement {
  const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');
  if (!panel) throw new Error('no panel');
  return panel;
}

describe('landing audience switch', () => {
  it('moves to the maintainer benefits with the arrow key and back with a click', async () => {
    const contribute = tab('I want to contribute');
    const maintain = tab('I maintain a project');
    expect(panelFor(contribute).hidden).toBe(false);
    expect(panelFor(maintain).hidden).toBe(true);

    contribute.focus();
    await act(async () => {
      contribute.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(maintain.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(maintain);
    expect(panelFor(maintain).hidden).toBe(false);
    expect(panelFor(contribute).hidden).toBe(true);

    await act(async () => {
      contribute.click();
    });
    expect(contribute.getAttribute('aria-selected')).toBe('true');
    expect(panelFor(contribute).hidden).toBe(false);
    expect(panelFor(maintain).hidden).toBe(true);
  });
});
