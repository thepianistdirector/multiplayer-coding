import { readFileSync } from 'node:fs';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { AuthShell } from '../components/tanduna/AuthShell';
import { AuthOnboarding } from '../components/tanduna/AuthOnboarding';
import SignInPage from '../app/auth/sign-in/page';
import SignUpPage from '../app/auth/sign-up/page';

vi.mock('../lib/actor', () => ({ currentActor: async () => null }));
vi.mock('../components/tanduna/ClerkAuthPanel', () => ({ ClerkAuthPanel: () => null }));

vi.mock('next/navigation', () => ({ usePathname: () => '/auth/sign-in' }));
beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

it('labels the account screens as public beta beside the brand, like every other header', () => {
  const html = renderToStaticMarkup(createElement(AuthShell, { title: 'Sign in to Tanduna', children: 'Form' }));
  const header = html.split('</header>')[0]!;
  expect(header).toMatch(/<a[^>]*class="td-brand"[^>]*>[\s\S]*Tanduna[\s\S]*class="td-beta"[^>]*>Beta<\/span><\/a>/);
});

it('keeps space under the heading itself, because the Clerk widget and its notices bring none', () => {
  const css = readFileSync(new URL('../components/tanduna/AuthShell.module.css', import.meta.url), 'utf8');
  expect(/^\.head \{[^}]*\}/m.exec(css)?.[0]).toContain('margin-bottom: 28px;');
});

it('points first-time contributors to available quests before setup, with a separate publishing path', () => {
  const html = renderToStaticMarkup(createElement(AuthOnboarding, { displayName: 'Test', username: 'test', projectCount: 0 }));
  const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  expect(links[0]).toBe('/quests?open=1');
  expect(links).toEqual(expect.arrayContaining(['/projects', '/new', '/docs/connect-through-mcp', '/docs/work-with-your-agent', '/me']));
});

it('explains the return trip without promising or changing the claim', async () => {
  vi.stubEnv('AUTH_MODE', 'clerk');
  try {
    for (const page of [SignInPage, SignUpPage]) {
      const render = async (next: string) => renderToStaticMarkup(await page({ searchParams: Promise.resolve({ next }) }));
      const ticket = await render('/projects/sky/quests/tsk_03');
      expect(ticket).toContain('Back to the quest');
      expect(ticket).toContain('Signing in does not reserve it');
      expect(ticket).toContain('href="/projects/sky/quests/tsk_03"');
      const settings = await render('/projects/sky/settings');
      expect(settings).toContain('project settings');
      if (page === SignUpPage) expect(settings).not.toContain('the account you manage this project with');
      expect(await render('/projects/sky')).toContain('Back to the project');
      expect(await render('/new')).toContain('GitHub repository');
      const ignored = await render('//invalid.example');
      expect(ignored).not.toContain('invalid.example');
      expect(ignored).not.toContain('Back to the quest');
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
