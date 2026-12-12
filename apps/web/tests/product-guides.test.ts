import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { HowItWorks } from '../components/tanduna/HowItWorks';
import { StartCampaign } from '../components/tanduna/StartCampaign';
import { DocsBrowser } from '../components/tanduna/DocsBrowser';
import { GuideSection } from '../components/tanduna/GuideSection';
import { GUIDE_SECTIONS } from '../components/tanduna/GuideContent';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

it('shows an illustrative pull request, specific feedback and a separate path to actual work', () => {
  const html = renderToStaticMarkup(createElement(HowItWorks, { viewer: null }));
  expect(html).toContain('Example pull request');
  expect(html).toContain('aria-label="Example changes"');
  expect(html.match(/aria-pressed="(true|false)"/g)).toHaveLength(4);
  expect(html).toContain('Bounced');
  expect(html).toContain('src/player/theme.css');
  expect(html).toContain('href="/quests?open=1"');
  expect(html).toContain('href="/start"');
  expect(html).not.toContain('2 contributors');
});

it('lets a maintainer take the example away and routes creation according to the viewer', () => {
  for (const viewer of [null, { displayName: 'Owner', username: 'owner' }]) {
    const html = renderToStaticMarkup(createElement(StartCampaign, { viewer }));
    expect(html).toContain('Copy issue template');
    expect(html).toContain('Start from an issue');
    expect(html).toContain('href="/docs/start-a-project"');
    expect(html).toContain(viewer ? 'href="/new"' : 'href="/auth/sign-up?next=%2Fnew"');
    expect(html).toContain('public GitHub repository');
    expect(html).toContain('open-source license');
    expect(html).not.toContain('github.com/motion-foundry/studio');
  }
});

it('leads with documentation search and links directly to the glossary and the first walk-through', () => {
  const html = renderToStaticMarkup(createElement(DocsBrowser));
  expect(html).toMatch(/<h1[^>]*>Documentation<\/h1>/);
  expect(html.indexOf('role="search"')).toBeLessThan(html.indexOf('Copy setup for my agent'));
  expect(html).toContain('href="#glossary"');
  expect(html).toContain('href="/docs/your-first-hour"');
  expect(renderToStaticMarkup(createElement(DocsBrowser, { query: 'claim' }))).toContain('href="/docs#glossary"');
});

it('puts guide steps and the client-specific connection instructions within reach', () => {
  for (const section of GUIDE_SECTIONS) {
    const html = renderToStaticMarkup(createElement(GuideSection, { section }));
    expect(html).toContain('href="#steps-title"');
    expect(html).toContain('href="#limits-title"');
    if (section.extra === 'mcp-setup') {
      expect(html).toContain('href="#mcp-setup-title"');
      expect(html).toContain('Copy Codex commands');
      expect(html).toContain('Copy Claude Code command');
      expect(html).toContain('href="#connection-recovery"');
      expect(html).toContain('href="#check-connection"');
      expect(html.match(/type="radio"/g)).toHaveLength(3);
      expect(html).toContain('Codex CLI');
      expect(html.indexOf('id="mcp-setup-title"')).toBeLessThan(html.indexOf('id="check-connection"'));
    }
  }
});

it('recognizes an existing website session without implying the agent is connected', () => {
  const section = GUIDE_SECTIONS.find((guide) => guide.extra === 'mcp-setup')!;
  const html = renderToStaticMarkup(createElement(GuideSection, { section, signedIn: true }));
  expect(html).toContain('You are signed in on this website.');
  expect(html).toContain('Your agent needs its own connection.');
  expect(html).not.toContain('href="/auth/sign-up"');
  expect(html).toContain('Copy read-only check');
});
