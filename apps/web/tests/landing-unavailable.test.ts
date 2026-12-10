import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// When the database refuses connections (Neon over quota, 2026-12-09), the landing still explains
// Tanduna and says live projects are offline, instead of answering 500.
const mocks = vi.hoisted(() => ({ actor: vi.fn(), searchProjects: vi.fn(), getPublicQuestFacets: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next/server', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/server')>()), connection: async () => {} }));
vi.mock('../lib/actor', () => ({ currentActor: mocks.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => ({ searchProjects: mocks.searchProjects, getPublicQuestFacets: mocks.getPublicQuestFacets }) }));

import LandingPage from '../app/page';
import PageError from '../app/error';

const quotaError = new Error('Your account or project has exceeded the quota. Upgrade your plan to increase limits.');
const text = (html: string) => html.replace(/<!-- -->/g, '');

describe('pages without live data', () => {
  beforeAll(() => vi.stubGlobal('React', React));

  it('renders the landing with an offline notice when the database refuses connections', async () => {
    mocks.actor.mockRejectedValue(quotaError);
    mocks.searchProjects.mockRejectedValue(quotaError);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const html = text(renderToStaticMarkup(await LandingPage()));
    expect(error).toHaveBeenCalledWith('Landing rendered without live data', quotaError);
    error.mockRestore();
    expect(html).toContain('AI slop is killing open source.');
    expect(html).toContain('Projects are offline for a moment');
    expect(html).toContain('Live projects are not loading right now.');
    expect(html).toContain('role="status"');
    expect(html).not.toContain('The first roadmaps are on their way');
    expect(html).not.toContain('exceeded the quota');
  });

  it('keeps the live landing when data loads', async () => {
    mocks.actor.mockResolvedValue(null);
    mocks.searchProjects.mockResolvedValue([]);
    // With no public projects there is nothing to count, so a failing quest read cannot matter.
    mocks.getPublicQuestFacets.mockRejectedValue(quotaError);
    const html = text(renderToStaticMarkup(await LandingPage()));
    expect(html).toContain('The first roadmaps are on their way');
    expect(html).not.toContain('Projects are offline for a moment');
    expect(mocks.getPublicQuestFacets).not.toHaveBeenCalled();
  });

  it('shows a retry and the pages that need no live data when a page fails', () => {
    const html = renderToStaticMarkup(createElement(PageError));
    expect(html).toContain('This page could not load.');
    expect(html).toContain('Try again');
    expect(html).toContain('href="/how-it-works"');
    // The brand leads back home; no account control runs without knowing the viewer.
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*class="td-brand"|<a[^>]*class="td-brand"[^>]*href="\/"/);
    expect(html).not.toContain('Join free');
  });
});
