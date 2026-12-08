import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppFrame, SidebarHeader, SiteFrame } from '../components/tanduna/Frame';
import { requestAccountSignOut } from '../components/tanduna/AccountAction';
import { AppNavLinks } from '../components/tanduna/AppNav';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const viewer = { displayName: 'Local Person', username: 'local-person' };
describe('ordinary account navigation', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('sends workspace brand links to the landing while keeping Home at the account hub', () => {
    const html = renderToStaticMarkup(createElement(AppFrame, {
      viewer,
      sidebar: createElement(AppNavLinks, { viewer, projects: [] }),
      children: 'Workspace',
    }));
    const brands = [...html.matchAll(/<a\b[^>]*class="td-ws"[^>]*>/g)].map(([tag]) => tag);
    expect(brands).toHaveLength(3);
    for (const brand of brands) expect(brand).toContain('href="/"');
    expect(html).toMatch(/href="\/app"[^>]*>[\s\S]*?Home<\/span>/);
  });

  it('closes site pages with the footer and lets signed-in management pages leave it out', () => {
    const page = renderToStaticMarkup(createElement(SiteFrame, { viewer, children: 'Page' }));
    expect(page).toContain('class="td-footer"');
    const managed = renderToStaticMarkup(createElement(SiteFrame, { viewer, footer: false, children: 'Settings' }));
    expect(managed).not.toContain('class="td-footer"');
    // With a footer the page is a column at least one screen tall whose content grows, so the footer sits at the
    // bottom of a short page; without one it stays content-height.
    const classes = (html: string, pattern: RegExp) => (pattern.exec(html)?.[1] ?? '').split(/\s+/);
    const root = (html: string) => classes(html, /^<div class="([^"]*)"/);
    const content = (html: string) => classes(html, /<div id="content"[^>]*class="([^"]*)"/);
    expect(root(page)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'min-h-dvh']));
    expect(content(page)).toContain('flex-1');
    expect(root(managed)).not.toContain('min-h-dvh');
  });

  it('shows the signed-in username in the site header, its menu and the workspace sidebar', () => {
    // React may or may not separate adjacent text with <!-- -->; compare the text alone.
    const text = (html: string) => html.replace(/<!-- -->/g, '');
    const site = text(renderToStaticMarkup(createElement(SiteFrame, { viewer, children: 'Page' })));
    const header = site.split('</header>')[0]!;
    const handle = header.match(/<a[^>]*class="td-sitenav-user"[^>]*>([\s\S]*?)<\/a>/);
    expect(handle?.[0]).toContain('href="/u/local-person"');
    expect(handle?.[1]).toBe('@local-person');
    expect(header).toContain('Signed in as @local-person');
    const sidebar = text(renderToStaticMarkup(createElement(SidebarHeader, { viewer })));
    const profile = sidebar.match(/<a[^>]*class="td-sidebar-user"[^>]*>([\s\S]*?)<\/a>/);
    expect(profile?.[0]).toContain('href="/u/local-person"');
    // The visible name and handle are the link's accessible name; no aria-label overrides them.
    expect(profile?.[0]).not.toContain('aria-label');
    expect(profile?.[1]).toContain('<span class="td-sidebar-user-name">Local Person</span>');
    expect(profile?.[1]).toContain('<span class="td-sidebar-user-handle">@local-person</span>');
    const signedOut = renderToStaticMarkup(createElement(SiteFrame, { viewer: null, children: 'Page' }));
    expect(signedOut).not.toContain('td-sitenav-user');
  });

  it('requests sign-out with POST and accepts only the confirmed response', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ status: 'signed_out', redirectTo: '/auth/sign-in?notice=signed-out' }),
      );
    await expect(requestAccountSignOut(request)).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledWith('/api/v1/auth/sign-out', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
  });

  it('keeps a rejected or unconfirmed response out of the success path', async () => {
    for (const response of [
      Response.json({ error: 'unavailable' }, { status: 503 }),
      Response.json({ status: 'signed_out' }),
      Response.json({ status: 'pending', redirectTo: '/auth/sign-in?notice=signed-out' }),
    ]) {
      await expect(
        requestAccountSignOut(vi.fn<typeof fetch>().mockResolvedValue(response)),
      ).rejects.toThrow('Sign-out was not confirmed');
    }
  });

  it('propagates response loss instead of reporting sign-out success', async () => {
    await expect(
      requestAccountSignOut(vi.fn<typeof fetch>().mockRejectedValue(new Error('Lost response'))),
    ).rejects.toThrow('Lost response');
  });

  for (const signedIn of [false, true]) {
    it(`keeps a ${signedIn ? 'sign-out POST' : 'sign-in link'} in the public header outside the disclosure`, () => {
      const html = renderToStaticMarkup(
        createElement(SiteFrame, { viewer: signedIn ? viewer : null, children: 'Page' }),
      );
      const headerBeforeMenu = html.split('<details')[0]!;
      if (signedIn) {
        expect(headerBeforeMenu).toContain('action="/api/v1/auth/sign-out" method="post"');
        expect(headerBeforeMenu).toContain('>Sign out</button>');
      } else {
        expect(headerBeforeMenu).toContain(
          'class="td-btn td-btn-sm shrink-0" href="/auth/sign-in"',
        );
        expect(headerBeforeMenu).not.toContain('>Sign out</button>');
      }
    });

    it(`keeps the ${signedIn ? 'signed-in' : 'signed-out'} workspace account action in desktop and mobile chrome`, () => {
      const who = signedIn ? viewer : null;
      const html = renderToStaticMarkup(
        createElement(AppFrame, {
          viewer: who,
          sidebar: createElement(SidebarHeader, { viewer: who }),
          children: 'Workspace',
        }),
      );
      const sidebar = html.split('</aside>')[0]!;
      const mobileBeforeMenu = html.split('class="td-mobilebar"')[1]!.split('<details')[0]!;
      const action = signedIn
        ? 'action="/api/v1/auth/sign-out" method="post"'
        : 'href="/auth/sign-in"';
      expect(sidebar).toContain(action);
      expect(mobileBeforeMenu).toContain(action);
      if (signedIn) expect(sidebar).toContain('Signed in as Local Person');
      // The brand's margin-right: auto (.td-ws) is the bar's only spring, so the account action
      // sits beside the menu at the right edge; a second auto margin after it split the
      // free space and left the action floating mid-bar on phones.
      const afterBrand = html.split('class="td-mobilebar"')[1]!.split('</a>').slice(1).join('</a>').split('id="content"')[0]!;
      expect(afterBrand).not.toMatch(/class="[^"]*\bm[lrx]-auto\b/);
    });
  }
});
