import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ProjectBar } from '../components/tanduna/ProjectNav';

const route = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const project = { slug: 'demo', name: 'Demo Project', visibility: 'PUBLIC' };
const render = () => renderToStaticMarkup(createElement(ProjectBar, { project }));

/** Labels of the project bar's links marked as the current page. */
function current(pathname: string): string[] {
  route.pathname = pathname;
  const html = render();
  return [...html.matchAll(/<a\b[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map(([, inner]) =>
    inner!.replace(/<[^>]+>/g, '').trim(),
  );
}

it('keeps Overview current on the pages reached from it', () => {
  for (const path of ['story', 'images']) {
    expect(current(`/p/demo/${path}`), path).toEqual(['Overview']);
  }
});

it('marks only the matching section elsewhere', () => {
  expect(current('/p/demo')).toEqual(['Overview']);
  expect(current('/p/demo/tasks/tsk_1')).toEqual(['Quests']);
  expect(current('/p/demo/members')).toEqual(['Members']);
  expect(current('/p/demo/storyline')).toEqual([]);
});

it('names the project and links its public page', () => {
  const html = render();
  expect(html).toContain('Demo Project');
  expect(html).toContain('href="/projects/demo"');
  expect(html).not.toContain('Private');
});

it('says when a project is not public', () => {
  const html = renderToStaticMarkup(createElement(ProjectBar, { project: { ...project, visibility: 'PRIVATE' } }));
  expect(html).toContain('Private');
});
