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

  it('serves public Markdown with the fifty-two exact tools and usable schemas', async () => {
    const index = getIndex();
    const full = getFull();
    expect(index.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await index.text()).toContain('https://tanduna.com/llms-full.txt');
    const markdown = await full.text();
    const names = [...markdown.matchAll(/^### (tanduna\.[a-z_.]+)$/gm)].map((match) => match[1]);
    expect(names).toEqual([
      'tanduna.task_questions.create', 'tanduna.task_questions.get',
      'tanduna.task_questions.list', 'tanduna.task_questions.history',
      'tanduna.task_questions.record_decision',
      'tanduna.projects.search', 'tanduna.projects.get', 'tanduna.tasks.list',
      'tanduna.tasks.get', 'tanduna.tasks.get_requirements', 'tanduna.tasks.set_requirements', 'tanduna.tasks.set_model_requirement', 'tanduna.tasks.brief', 'tanduna.proposals.list',
      'tanduna.proposals.get', 'tanduna.repositories.candidates', 'tanduna.projects.create', 'tanduna.projects.update_story', 'tanduna.projects.update_identity', 'tanduna.projects.set_category', 'tanduna.projects.update_roadmap', 'tanduna.projects.add_image', 'tanduna.projects.remove_image', 'tanduna.projects.join',
      'tanduna.channels.read', 'tanduna.channels.post_message',
      'tanduna.threads.read', 'tanduna.threads.post_reply', 'tanduna.inbox.list',
      'tanduna.proposals.create', 'tanduna.proposals.open_vote',
      'tanduna.proposals.vote', 'tanduna.tasks.create', 'tanduna.tasks.claim',
      'tanduna.tasks.release', 'tanduna.tasks.update',
      'tanduna.task_plans.get_draft',
      'tanduna.task_plans.save_draft',
      'tanduna.task_plans.submit_draft',
      'tanduna.task_plans.list_published',
      'tanduna.task_publications.get', 'tanduna.task_publications.review', 'tanduna.task_publications.review_brief', 'tanduna.task_publications.submit_review', 'tanduna.task_publications.create_correction', 'tanduna.task_publications.withdraw', 'tanduna.tasks.supersede', 'tanduna.tasks.close', 'tanduna.proposals.decide',
      'tanduna.tasks.get_gauntlet', 'tanduna.tasks.set_gauntlet',
      'tanduna.needs.list_public', 'tanduna.needs.list', 'tanduna.needs.get',
      'tanduna.needs.find_created', 'tanduna.needs.publish', 'tanduna.needs.update', 'tanduna.needs.set_status',
    ]);
    const schemas = [...markdown.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) => JSON.parse(match[1]!));
    expect(schemas).toHaveLength(58);
    const schemaByName = new Map(names.map((name, index) => [name, schemas[index]]));
    expect(TANDUNA_MCP_TOOLS.map(tool => tool.name)).toEqual(names);
    for (const tool of TANDUNA_MCP_TOOLS) expect(schemaByName.get(tool.name), tool.name).toEqual(tool.inputSchema);
    expect(schemaByName.get('tanduna.tasks.brief').required).toEqual(['projectSlug', 'taskId']);
    expect(schemaByName.get('tanduna.tasks.update').required).toEqual(['projectSlug', 'taskId', 'fields']);
    expect(schemaByName.get('tanduna.repositories.candidates').additionalProperties).toBe(false);
    expect(schemaByName.get('tanduna.channels.read').properties.since.type).toBe('integer');
    expect(markdown).toContain('signing in through Tanduna’s page in your browser');
    expect(markdown).toContain('claude mcp add --transport http tanduna https://tanduna.com/api/mcp');
    expect(markdown).toContain('A saved server entry alone is not a successful connection');
    expect(markdown).toContain('Public projects created during beta stay free after it');
    expect(markdown).toContain('codex mcp login tanduna');
    expect(markdown).not.toContain('tanduna-mcp-codex-login.mjs');
  });

  it('documents the actual durable-question surface without granting execution or hosted acceptance', async () => {
    const reference = readFileSync(new URL('../../../docs/product/tanduna-mcp.md', import.meta.url), 'utf8');
    const conversation = readFileSync(new URL('../../../docs/product/mcp-conversation-reads.md', import.meta.url), 'utf8');
    const tableNames = [...reference.matchAll(/^\| `(tanduna\.[a-z_.]+)` \|/gm)].map(match => match[1]);
    expect([...tableNames].sort()).toEqual(TANDUNA_MCP_TOOLS.map(tool => tool.name).sort());
    for (const text of [AGENT_SETUP_BRIEF, await getIndex().text(), await getFull().text()]) {
      for (const required of ['tanduna.task_questions.create', 'tanduna.task_questions.record_decision',
        'expectedRevision (the quest revision', 'expectedDecisionRevision', 'matchesCurrentTaskRevision',
        'WAIT, CONTINUE or STOP', 'does not accept a task or grant execution permission',
        'documentation is not hosted-client acceptance']) expect(text).toContain(required);
      expect(text).not.toContain('no tool marks a saved blocker resolved');
      expect(text).not.toContain('current expectedTaskRevision');
    }
    // llms-full may list the deprecated alias in its rename table and schemas; the brief never teaches it.
    expect(AGENT_SETUP_BRIEF).not.toContain('expectedTaskRevision');
    expect(reference).not.toContain('current `expectedTaskRevision`');
    expect(conversation).not.toContain('There is no saved decision object');
    expect(conversation).toContain('never records that decision automatically');
    expect(reference).toContain('`recorded` (the original historical answer)');
    expect(reference).toContain('`question` (the current view)');
    expect(reference).toContain('A stale `expectedDecisionRevision` conflicts');
    expect(reference).toContain('Questions beside acceptance criteria');
    expect(reference).toContain('does not prove a deployed or authenticated hosted-client workflow');
    expect(reference).not.toContain('do not provide a web question editor');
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
    expect(html.match(/<details>/g)).toHaveLength(58);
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
    expect(html).toContain('Task questions');
    expect(html).not.toContain('Task_questions');
  });

  it('makes MCP setup reachable from the landing without promising automatic execution', () => {
    const html = renderToStaticMarkup(createElement(LandingPresentation, { viewer: null, campaigns: [], state: 'example', presentation: null, totals: { projects: 0, tasks: 0, decisions: 0 } }));
    expect(html).toContain('href="/guide/connect-through-mcp"');
    expect(html).toContain('Copy setup for my agent');
    expect(html).toContain('find contributor needs');
    expect(html).toContain('The maintainer reviews your contribution.');
    // Backer forms and stations that do not run yet are marked, never promised as live.
    expect(html).toContain('Soon');
    expect(html).toContain('Lend a capped key');
    expect(html).toContain('Autopilot follows later');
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
    expect(searchDocumentation('paired program').glossary.map((entry) => entry.term)).toEqual(['Runner']);
    const html = renderToStaticMarkup(createElement(DocsBrowser, { query: 'paired program' }));
    expect(html).toContain('Runner');
    expect(html).not.toContain('No matching guides or tools.');
  });

  it('states unlimited free beta creation, the public-only stay-free promise and after-beta plans on the pricing page', async () => {
    const section = GUIDE_SECTIONS.find((guide) => guide.slug === 'start-a-project')!;
    const html = renderToStaticMarkup(createElement(GuideSection, { section }));
    expect(html).not.toContain('<th scope="row">Free</th>');
    const full = await getFull().text();
    const index = await getIndex().text();
    for (const text of [html, full, index, AGENT_SETUP_BRIEF]) {
      expect(text).toMatch(/everyone may create unlimited public and private projects for free/i);
      expect(text).toMatch(/public projects created during beta stay free after it/i);
      expect(text).toMatch(/pricing page|\/pricing/);
      expect(text).toMatch(/nothing is charged during beta/i);
      // The stay-free promise is public-only; no copy grandfathers private projects or caps beta creation.
      expect(text).not.toMatch(/private projects? (created during beta )?stay free/i);
      expect(text).not.toMatch(/one published campaign|not announced/i);
    }
    for (const text of [html, full, index]) expect(text).toContain('Reading, joining, discussing and voting are free');
    expect(html).toContain('Creator plans, on the pricing page');
    expect(html).toContain('without a project limit');
    expect(html).toContain('a private project is not a campaign');
    expect(full).toContain('Your provider credentials stay on your machine');
    expect(full).toContain('Tanduna never receives your agent’s API keys, subscription session or browser cookies');
    expect(index).toContain('Public Tanduna visibility alone is insufficient');
    expect(index).toContain('public GitHub repository and an established open-source license');
    expect(index).toContain('Capacity pledging, automatic execution and confirmed-contribution voting credit are upcoming');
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
    expect(await getFull().text()).toContain('(https://tanduna.com/guide/connect-through-mcp#mcp-setup-title)');
  });
});
