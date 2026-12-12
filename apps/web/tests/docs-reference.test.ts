import { MCP_CONNECT_COMMANDS, MCP_CHECK_COMMAND, MCP_RECOVERY } from '../lib/mcp-guide-content';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import { readFileSync } from 'node:fs';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as getIndex } from '../app/llms.txt/route';
import { GET as getFull } from '../app/llms-full.txt/route';
import { DocsBrowser } from '../components/tanduna/DocsBrowser';
import { GuideMcpSetup } from '../components/tanduna/GuideMcpSetup';
import { GuideSection } from '../components/tanduna/GuideSection';
import { AuthOnboarding } from '../components/tanduna/AuthOnboarding';
import { GUIDE_SECTIONS, PREPARED_PROJECTS, guideHref } from '../components/tanduna/GuideContent';
import { searchDocumentation } from '../lib/docs-reference';
import { TANDUNA_MCP_TOOLS } from '../lib/mcp-tools';
import { AGENT_SETUP_BRIEF } from '../lib/agent-setup-brief';

describe('ordinary public documentation', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('serves public Markdown with the exact tools and usable schemas', async () => {
    const index = getIndex();
    const full = getFull();
    expect(index.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await index.text()).toContain('https://tanduna.com/llms-full.txt');
    const markdown = await full.text();
    const names = [...markdown.matchAll(/^### (tanduna\.[a-z_.]+)$/gm)].map((match) => match[1]);
    expect(names).toEqual([
      'tanduna.projects.search', 'tanduna.projects.get', 'tanduna.quests.list', 'tanduna.quests.get',
      'tanduna.me.get', 'tanduna.projects.create', 'tanduna.projects.update',
      'tanduna.quests.create', 'tanduna.quests.update', 'tanduna.quests.claim', 'tanduna.quests.release', 'tanduna.review.list',
    ]);
    const schemas = [...markdown.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) => JSON.parse(match[1]!));
    expect(schemas).toHaveLength(12);
    const schemaByName = new Map(names.map((name, index) => [name, schemas[index]]));
    expect(TANDUNA_MCP_TOOLS.map(tool => tool.name)).toEqual(names);
    for (const tool of TANDUNA_MCP_TOOLS) expect(schemaByName.get(tool.name), tool.name).toEqual(tool.inputSchema);
    expect(schemaByName.get('tanduna.quests.get').required).toEqual(['projectSlug', 'questId']);
    expect(schemaByName.get('tanduna.quests.update').required).toEqual(['projectSlug', 'questId']);
    expect(schemaByName.get('tanduna.me.get').additionalProperties).toBe(false);
    expect(schemaByName.get('tanduna.projects.update').required).toEqual(['projectSlug']);
    expect(markdown).toContain('signing in through Tanduna’s page in your browser');
    expect(markdown).toContain('claude mcp add --transport http tanduna https://tanduna.com/api/mcp');
    expect(markdown).toContain('A saved server entry alone is not a successful connection');
    expect(markdown).toContain('Public projects created during beta stay free after it');
    expect(markdown).toContain('codex mcp login tanduna');
    expect(markdown).not.toContain('tanduna-mcp-codex-login.mjs');
  });

  it('lists exactly the served tools in the reference table', () => {
    const reference = readFileSync(new URL('../../../docs/product/tanduna-mcp.md', import.meta.url), 'utf8');
    const tableNames = [...reference.matchAll(/^\| `(tanduna\.[a-z_.]+)` \|/gm)].map(match => match[1]);
    expect([...tableNames].sort()).toEqual(TANDUNA_MCP_TOOLS.map(tool => tool.name).sort());
  });

  it('reuses canonical guide content and finds body terms as well as exact tool names', async () => {
    const markdown = await getFull().text();
    for (const guide of GUIDE_SECTIONS) {
      expect(markdown).toContain(`https://tanduna.com${guideHref(guide.slug)}`);
      expect(markdown).toContain(guide.steps[0]!.body);
    }
    expect(searchDocumentation(' claim ').guides.map((guide) => guide.slug)).toContain('work-with-your-agent');
    expect(searchDocumentation('tanduna.quests.claim').tools.map((tool) => tool.name)).toEqual(['tanduna.quests.claim']);
    expect(searchDocumentation('brief MCP').tools.map((tool) => tool.name)).toContain('tanduna.quests.get');
  });

  it('renders native search, full guide navigation and expandable tool schemas', () => {
    const html = renderToStaticMarkup(createElement(DocsBrowser));
    const form = html.match(/<form\b[^>]*>/)?.[0];
    expect(form).toContain('action="/docs"');
    expect(form).toContain('method="get"');
    expect(form).toContain('role="search"');
    expect(html).toContain('name="q"');
    expect(html).toContain('href="/llms-full.txt"');
    for (const guide of GUIDE_SECTIONS) expect(html).toContain(`href="${guideHref(guide.slug)}"`);
    expect(html.match(/<details>/g)).toHaveLength(12);
    expect(html).toContain('Input schema');
  });

  it('keeps the connect commands and recovery aligned across HTML and agent Markdown', async () => {
    const markdown = await getFull().text();
    const html = renderToStaticMarkup(createElement(GuideMcpSetup));
    for (const command of [...MCP_CONNECT_COMMANDS, MCP_CHECK_COMMAND]) {
      expect(markdown).toContain(command);
      expect(html).toContain(command);
    }
    for (const entry of MCP_RECOVERY) {
      expect(markdown).toContain(entry.problem);
      expect(html).toContain(entry.problem);
    }
    expect(searchDocumentation('codex mcp login').guides.map(guide => guide.slug)).toContain('connect-through-mcp');
    expect(searchDocumentation('account link').guides.map(guide => guide.slug)).toContain('connect-through-mcp');
  });

  it('distinguishes hosted setup and makes a read-only check available in the actual target client', async () => {
    const html = renderToStaticMarkup(createElement(GuideMcpSetup));
    const reference = await getFull().text();
    expect(html).toContain('Copy server URL');
    expect(html).toContain('Copy read-only check');
    expect(html).toContain('href="https://chatgpt.com/plugins"');
    for (const text of [html, reference, AGENT_SETUP_BRIEF]) {
      expect(text).toContain('Codex Cloud');
      expect(text).toContain('tanduna.projects.search');
      expect(text).toContain('same workspace');
      expect(text).toContain('invalid_scope');
      expect(text).toContain('openid');
    }
    expect(html).toContain('No writes');
    expect(html).toContain('Do not use the public website');
    expect(html).toContain('Read-only');
    expect(html).toContain('Refresh tools');
    for (const term of ['Codex Cloud', 'invalid_scope', 'Read-only', 'Refresh tools']) {
      expect(searchDocumentation(term).guides.map((guide) => guide.slug)).toContain('connect-through-mcp');
    }
  });

  it('qualifies both local and hosted access wherever the beta setup is offered', async () => {
    const html = renderToStaticMarkup(createElement(GuideMcpSetup));
    for (const surface of [html, await getIndex().text(), await getFull().text()]) {
      expect(surface).toMatch(/not verified.{0,100}end to end.{0,65}local and hosted clients/i);
    }
  });

  it('makes MCP setup reachable from the landing without promising automatic execution', () => {
    const html = renderToStaticMarkup(createElement(LandingPresentation, { viewer: null }));
    expect(html).toContain('href="/docs/connect-through-mcp"');
    expect(html).toContain('Copy setup for my agent');
    expect(html).toContain('find open quests');
    expect(html).toContain('The maintainer reviews your contribution.');
    expect(html).toContain('Tanduna never sees your AI credentials.');
    expect(html).not.toMatch(/dispatch/i);
  });

  it('keeps search in the rendered form and offers a real clear path for empty results', () => {
    const query = '<unknown-document>';
    const html = renderToStaticMarkup(createElement(DocsBrowser, { query }));
    expect(html).toContain('value="&lt;unknown-document&gt;"');
    expect(html).toContain('0 results');
    expect(html).toContain('No matching guides or tools.');
    expect(html).toContain('href="/docs"');
    expect(html).toContain('href="/docs#guides"');
    expect(html).toContain('href="/docs#mcp"');
    expect(html).not.toContain('<unknown-document>');
    expect(html).not.toContain('<details>');
  });

  it('keeps the setup guide inventory identical to the current endpoint definitions', () => {
    const html = renderToStaticMarkup(createElement(GuideMcpSetup));
    const names = [...html.matchAll(/<code>(tanduna\.[a-z_.]+)<\/code>/g)].map((match) => match[1]);
    expect(names.sort()).toEqual(TANDUNA_MCP_TOOLS.map((tool) => tool.name).sort());
    expect(html).toContain(`${TANDUNA_MCP_TOOLS.length} scoped tools`);
  });

  it('finds supplementary project, quote and glossary content rendered in documentation', () => {
    expect(searchDocumentation('Commonwild').guides.map((guide) => guide.slug)).toContain('support-a-project');
    expect(searchDocumentation('without a project limit').guides.map((guide) => guide.slug)).toContain('start-a-project');
    expect(searchDocumentation('Model Context Protocol').glossary.map((entry) => entry.term)).toEqual(['MCP']);
    const html = renderToStaticMarkup(createElement(DocsBrowser, { query: 'Model Context Protocol' }));
    expect(html).toContain('MCP');
    expect(html).not.toContain('No matching guides or tools.');
  });

  it('states unlimited free beta creation and the public-only stay-free promise, with no paid plan', async () => {
    const section = GUIDE_SECTIONS.find((guide) => guide.slug === 'start-a-project')!;
    const html = renderToStaticMarkup(createElement(GuideSection, { section }));
    expect(html).not.toContain('<th scope="row">Free</th>');
    const full = await getFull().text();
    const index = await getIndex().text();
    for (const text of [html, full, index, AGENT_SETUP_BRIEF]) {
      expect(text).toMatch(/everyone may create unlimited public and private projects for free/i);
      expect(text).toMatch(/public projects created during beta stay free after it/i);
      expect(text).not.toMatch(/pricing page|\/pricing|creator plan/i);
      expect(text).toMatch(/nothing is charged during beta/i);
      // The stay-free promise is public-only; no copy grandfathers private projects or caps beta creation.
      expect(text).not.toMatch(/private projects? (created during beta )?stay free/i);
      expect(text).not.toMatch(/one published campaign|not announced/i);
    }
    for (const text of [html, full, index]) expect(text).toContain('Reading and joining are free');
    expect(html).toContain('without a project limit');
    expect(html).toContain('a private project is not a campaign');
    expect(full).toContain('Your provider credentials stay on your machine');
    expect(full).toContain('Tanduna never receives your agent’s API keys, subscription session or browser cookies');
    expect(index).toContain('Public Tanduna visibility alone is insufficient');
    expect(index).toContain('public GitHub repository and an established open-source license');
    const onboarding = renderToStaticMarkup(createElement(AuthOnboarding, { displayName: 'Fixture', username: 'fixture', projectCount: 0 }));
    expect(onboarding).toContain('Codex or Claude Code');
    expect(onboarding).not.toContain('GitHub-only accounts use the web workspace');
  });

  it('lists all fourteen planning projects without implying implemented software or execution', async () => {
    const section = GUIDE_SECTIONS.find(guide => guide.slug === 'support-a-project')!;
    const html = renderToStaticMarkup(createElement(GuideSection, { section }));
    const full = await getFull().text();
    expect(PREPARED_PROJECTS).toHaveLength(14);
    expect(new Set(PREPARED_PROJECTS.map(project => project.slug)).size).toBe(14);
    for (const project of PREPARED_PROJECTS) {
      expect(html).toContain(`href="/projects/${project.slug}"`);
      expect(html).toContain(`href="${project.repository}"`);
      expect(full).toContain(`https://tanduna.com/projects/${project.slug}`);
      expect(full).toContain(project.repository);
    }
    expect(html).toContain('No product is built');
    expect(full).toContain('does not claim completed software or capacity execution');
  });

  it('teaches the client’s own browser sign-in everywhere, never the retired login helper', async () => {
    for (const text of [renderToStaticMarkup(createElement(GuideMcpSetup)), AGENT_SETUP_BRIEF, await getFull().text()]) {
      expect(text).toContain('codex mcp add tanduna --url https://tanduna.com/api/mcp');
      expect(text).toContain('claude mcp add --transport http tanduna https://tanduna.com/api/mcp');
      expect(text).not.toContain('tanduna-mcp-codex-login');
      expect(text).not.toContain('--check');
      expect(text).toContain('codex mcp get tanduna');
    }
    // The guide step's link to the setup commands resolves outside the guide page too.
    expect(await getFull().text()).toContain('(https://tanduna.com/docs/connect-through-mcp#mcp-setup-title)');
  });
});
