import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppFrame, SiteFrame } from '../components/tanduna/Frame';
import { requestAccountSignOut } from '../components/tanduna/AccountAction';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const viewer = { displayName: 'Local Person', username: 'local-person' };
const frames = [['site', SiteFrame], ['workspace', AppFrame]] as const;
/** Where the top bar's own navigation goes, in order. */
function primaryLinks(html: string): string[] {
  const nav = /<nav aria-label="Primary"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';
  return [...nav.matchAll(/href="([^"]+)"/g)].map(([, href]) => href!);
}
describe('ordinary account navigation', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('puts one top bar on workspace pages, with no sidebar and no footer', () => {
    const html = renderToStaticMarkup(createElement(AppFrame, { viewer, children: 'Workspace' }));
    expect(html.match(/<header\b/g)).toHaveLength(1);
    expect(html).toContain('<header class="td-sitenav">');
    expect(html).not.toContain('<aside');
    expect(html).not.toContain('class="td-footer"');
    expect(html).toMatch(/<div id="content"[^>]*>Workspace</);
  });

  it.each(frames)('reaches every signed-in destination from the %s top bar', (_name, frame) => {
    const html = renderToStaticMarkup(createElement(frame, { viewer, children: 'Page' }));
    expect(primaryLinks(html)).toEqual(['/app', '/app/quests', '/app/review', '/app/inbox', '/quests', '/explore', '/docs']);
  });

  it.each(frames)('shows a visitor the public destinations in the %s top bar', (_name, frame) => {
    const html = renderToStaticMarkup(createElement(frame, { viewer: null, children: 'Page' }));
    expect(primaryLinks(html)).toEqual(['/quests', '/explore', '/how-it-works', '/start', '/docs']);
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

  it.each(frames)('shows the signed-in username in the %s header and its menu', (_name, frame) => {
    // React may or may not separate adjacent text with <!-- -->; compare the text alone.
    const text = (html: string) => html.replace(/<!-- -->/g, '');
    const header = text(renderToStaticMarkup(createElement(frame, { viewer, children: 'Page' }))).split('</header>')[0]!;
    const handle = header.match(/<a[^>]*class="td-sitenav-user"[^>]*>([\s\S]*?)<\/a>/);
    expect(handle?.[0]).toContain('href="/u/local-person"');
    expect(handle?.[1]).toBe('@local-person');
    // Narrow screens hide the handle, so the menu carries the way to your profile.
    const menu = header.slice(header.indexOf('<details'));
    expect(menu.match(/<a[^>]*href="\/u\/local-person"[^>]*>[\s\S]*?<\/a>/)?.[0]).toContain('Signed in as @local-person');
    expect(renderToStaticMarkup(createElement(frame, { viewer: null, children: 'Page' }))).not.toContain('td-sitenav-user');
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
    it.each(frames)(`keeps a ${signedIn ? 'sign-out POST' : 'sign-in link'} in the %s header outside the menu`, (_name, frame) => {
      const html = renderToStaticMarkup(createElement(frame, { viewer: signedIn ? viewer : null, children: 'Page' }));
      const headerBeforeMenu = html.split('<details')[0]!;
      if (signedIn) {
        expect(headerBeforeMenu).toContain('action="/api/v1/auth/sign-out" method="post"');
        expect(headerBeforeMenu).toContain('>Sign out</button>');
      } else {
        expect(headerBeforeMenu).toContain('class="td-btn td-btn-sm shrink-0" href="/auth/sign-in"');
        expect(headerBeforeMenu).not.toContain('>Sign out</button>');
      }
    });
  }
});
