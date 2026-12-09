import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ProjectTabs } from '../components/tanduna/ProjectNav';

const route = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

/** Labels of the strip's links marked as the current page. */
function current(pathname: string): string[] {
  route.pathname = pathname;
  const html = renderToStaticMarkup(createElement(ProjectTabs, { slug: 'demo' }));
  return [...html.matchAll(/<a\b[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map(([, inner]) =>
    inner!.replace(/<[^>]+>/g, '').trim(),
  );
}

it('keeps Overview current on the pages reached from it', () => {
  for (const path of ['builds', 'builds/slt_1', 'treasury', 'story', 'images']) {
    expect(current(`/p/demo/${path}`), path).toEqual(['Overview']);
  }
});

it('marks only the matching section elsewhere', () => {
  expect(current('/p/demo')).toEqual(['Overview']);
  expect(current('/p/demo/tasks/tsk_1')).toEqual(['Quests']);
  expect(current('/p/demo/storyline')).toEqual([]);
  expect(current('/p/other/builds')).toEqual([]);
});
