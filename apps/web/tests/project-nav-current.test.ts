import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Bar, ViewBar } from '../components/tanduna/LocationBar';
import { ProjectBar } from '../components/tanduna/ProjectNav';

const route = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const project = { slug: 'demo', name: 'Demo Project', visibility: 'PUBLIC' };
const render = (canManage = false, visibility = 'PUBLIC') =>
  renderToStaticMarkup(createElement(ProjectBar, { project: { ...project, visibility }, canManage }));

const text = (inner: string) => inner.replace(/<[^>]+>/g, '').trim();

/** The bar's tabs as [label, destination]. */
function tabs(html: string): [string, string][] {
  const nav = html.match(/<nav[^>]*aria-label="Project sections"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? '';
  return [...nav.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => [text(inner!), attrs!.match(/href="([^"]+)"/)![1]!]);
}

/** Labels of the project bar's links marked as the current page. */
function current(pathname: string, canManage = true): string[] {
  route.pathname = pathname;
  return [...render(canManage).matchAll(/<a\b[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map(([, inner]) => text(inner!));
}

it('keeps the project’s name and the list filters inside named regions', () => {
  const bar = renderToStaticMarkup(createElement(Bar, { crumbs: [{ label: 'Close quest' }], meta: 'Ready' }));
  expect(bar).toMatch(/^<section [^>]*aria-label="Page context"[\s\S]*?class="td-bar-meta">Ready<\/[^>]+><\/section>$/);
  expect(render()).toMatch(/^<section [^>]*aria-label="Project"/);
  expect(renderToStaticMarkup(createElement(ViewBar, { label: 'Show', children: 'filters' }))).toMatch(/^<section [^>]*aria-label="List filters"/);
});

it('offers the same sections on every project page, and settings only to maintainers', () => {
  const everyone: [string, string][] = [
    ['Roadmap', '/projects/demo'],
    ['Quests', '/projects/demo/quests'],
    ['Members', '/projects/demo/members'],
  ];
  expect(tabs(render())).toEqual(everyone);
  expect(tabs(render(true))).toEqual([...everyone, ['Review', '/projects/demo/review'], ['Settings', '/projects/demo/settings']]);
});

it('marks the section you are on, on public and work pages alike', () => {
  for (const [path, tab] of [
    ['/projects/demo', 'Roadmap'],
    ['/projects/demo/quests/tsk_1', 'Quests'],
    ['/projects/demo/quests', 'Quests'],
    ['/projects/demo/quests/new', 'Quests'],
    ['/projects/demo/quests/tsk_1/edit', 'Quests'],
    ['/projects/demo/members', 'Members'],
    ['/projects/demo/review', 'Review'],
    ['/projects/demo/settings', 'Settings'],
    ['/projects/demo/settings/story', 'Settings'],
    ['/projects/demo/settings/images', 'Settings'],
    ['/projects/demo/settings/roadmap', 'Settings'],
    ['/projects/demo/settings/details', 'Settings'],
  ] as const) {
    expect(current(path), path).toEqual([tab]);
  }
  expect(current('/projects/demo/settings-old')).toEqual([]);
});

it('still says where a member without settings is on the project’s work pages', () => {
  for (const path of ['/projects/demo/settings', '/projects/demo/settings/images', '/projects/demo/settings/story', '/projects/demo/settings/details']) {
    expect(current(path, false), path).toEqual(['Roadmap']);
  }
});

it('names the project and says when it is not public', () => {
  expect(render()).toContain('Demo Project');
  expect(render()).not.toContain('Private');
  expect(render(false, 'PRIVATE')).toContain('Private');
});
