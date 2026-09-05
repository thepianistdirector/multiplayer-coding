import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as getIndex } from '../app/llms.txt/route';
import { GET as getFull } from '../app/llms-full.txt/route';
import { DocsBrowser } from '../components/tanduna/DocsBrowser';
import { GUIDE_SECTIONS, guideHref } from '../components/tanduna/GuideContent';
import { searchDocumentation } from '../lib/docs-reference';

describe('ordinary public documentation', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('serves public Markdown with the twenty-one exact tools and usable schemas', async () => {
    const index = getIndex();
    const full = getFull();
    expect(index.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await index.text()).toContain('https://tanduna.com/llms-full.txt');
    const markdown = await full.text();
    const names = [...markdown.matchAll(/^### (tanduna\.[a-z_.]+)$/gm)].map((match) => match[1]);
    expect(names).toEqual([
      'tanduna.projects.search', 'tanduna.projects.get', 'tanduna.tasks.list',
      'tanduna.tasks.get', 'tanduna.tasks.brief', 'tanduna.proposals.list',
      'tanduna.proposals.get', 'tanduna.projects.create', 'tanduna.projects.join',
      'tanduna.channels.post_message', 'tanduna.proposals.create', 'tanduna.proposals.open_vote',
      'tanduna.proposals.vote', 'tanduna.tasks.create', 'tanduna.tasks.claim',
      'tanduna.tasks.release', 'tanduna.tasks.update',
      'tanduna.task_plans.get_draft',
      'tanduna.task_plans.save_draft',
      'tanduna.task_plans.submit_draft',
      'tanduna.task_plans.list_published',
    ]);
    const schemas = [...markdown.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) => JSON.parse(match[1]!));
    expect(schemas).toHaveLength(21);
    expect(schemas[4].required).toEqual(['projectSlug', 'taskId']);
    expect(schemas[16].required).toEqual(['projectSlug', 'taskId', 'fields']);
    expect(markdown).toContain('Connect Codex or Claude Code through the local login helper');
    expect(markdown).toContain('--client claude --github');
    expect(markdown).toContain('A downloaded helper or saved configuration alone is not a successful connection');
    expect(markdown).toContain('Public projects created during beta stay free forever');
    expect(markdown).toContain('curl -fsS https://tanduna.com/downloads/tanduna-mcp-codex-login.mjs');
    expect(markdown).toContain('node tanduna-mcp-codex-login.mjs');
  });

  it('reuses canonical guide content and finds body terms as well as exact tool names', async () => {
    const markdown = await getFull().text();
    for (const guide of GUIDE_SECTIONS) {
      expect(markdown).toContain(`https://tanduna.com${guideHref(guide.slug)}`);
      expect(markdown).toContain(guide.steps[0]!.body);
    }
    expect(searchDocumentation(' claim ').guides.map((guide) => guide.slug)).toContain('work-with-your-agent');
    expect(searchDocumentation('tanduna.tasks.brief').tools.map((tool) => tool.name)).toEqual(['tanduna.tasks.brief']);
    expect(searchDocumentation('brief MCP').tools.map((tool) => tool.name)).toContain('tanduna.tasks.brief');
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
    expect(html.match(/<details>/g)).toHaveLength(21);
    expect(html).toContain('Input schema');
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
});
