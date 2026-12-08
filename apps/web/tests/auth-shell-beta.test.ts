import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { AuthShell } from '../components/tanduna/AuthShell';

vi.mock('next/navigation', () => ({ usePathname: () => '/auth/sign-in' }));
beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

it('labels the account screens as public beta beside the brand, like every other header', () => {
  const html = renderToStaticMarkup(createElement(AuthShell, { title: 'Sign in to Tanduna', children: 'Form' }));
  const header = html.split('</header>')[0]!;
  expect(header).toMatch(/<a[^>]*class="td-brand"[^>]*>[\s\S]*Tanduna[\s\S]*class="td-beta"[^>]*>Beta<\/span><\/a>/);
});
