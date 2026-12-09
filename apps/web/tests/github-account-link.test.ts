import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GitHubAccountLink } from '../components/tanduna/GitHubAccountLink';

const render = (props: Parameters<typeof GitHubAccountLink>[0]) =>
  renderToStaticMarkup(createElement(GitHubAccountLink, props));

describe('GitHub account link in profile settings', () => {
  // The test transform compiles JSX to React.createElement.
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('offers the link when none is saved and linking is live', () => {
    const html = render({ login: null, enabled: true, callbackStatus: null });
    expect(html).toContain('Not linked yet.');
    expect(html).toContain('Link GitHub account');
  });

  it('shows the linked login and no button', () => {
    const html = render({ login: 'octo-cat', enabled: true, callbackStatus: 'connected' });
    expect(html).toContain('href="https://github.com/octo-cat"');
    expect(html).toContain('@octo-cat');
    expect(html).toContain('GitHub account linked.');
    expect(html).not.toContain('Link GitHub account');
  });

  it('never claims a link the server did not save', () => {
    const html = render({ login: null, enabled: true, callbackStatus: 'connected' });
    expect(html).not.toContain('GitHub account linked.');
    expect(html).toContain('Link GitHub account');
  });

  it('says when linking is not configured', () => {
    const html = render({ login: null, enabled: false, callbackStatus: null });
    expect(html).toContain('GitHub linking is not configured on this server.');
    expect(html).not.toContain('<button');
  });
});
