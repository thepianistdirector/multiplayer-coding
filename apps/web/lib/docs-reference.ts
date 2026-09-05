import { GUIDE_SECTIONS, guideHref, type GuideSectionData } from '../components/tanduna/GuideContent';
import { TANDUNA_MCP_TOOLS } from './mcp-tools';

export const DOCS_ORIGIN = 'https://tanduna.com';
export const MCP_STATUS = 'The MCP endpoint and login helper are public. A complete Codex client login has not yet been verified. The helper requires a confirmed email/password account; GitHub-only accounts use the web workspace.';
export const BETA_POLICY = 'Public projects created during beta stay free forever. Create additional public projects free during beta. Publishing new projects after beta will require a paid creator account. Billing is not active.';
const MCP_SETUP = [
  'With Node.js and Codex installed, download the public helper and run it from your terminal:',
  '```sh\ncurl -fsS https://tanduna.com/downloads/tanduna-mcp-codex-login.mjs -o tanduna-mcp-codex-login.mjs\nnode tanduna-mcp-codex-login.mjs\n```',
  'Running the helper can add a named Tanduna MCP entry to your local Codex configuration if it is absent. It prompts for your confirmed Tanduna email/password and starts Codex with a short-lived session. Existing conflicting configuration is left unchanged. When the session expires, exit and run the helper again.',
].join('\n\n');

export const DOCS_QUICKSTART = [
  { title: 'Find your project', body: 'Explore public projects, read their plans and join one to participate.', href: '/explore', action: 'Explore projects' },
  { title: 'Choose how to help', body: 'Discuss a proposal, vote when its poll is open, or choose a task with acceptance criteria.', href: '/guide/support-a-project', action: 'Contributor guide' },
  { title: 'Bring your agent', body: 'Claim a task in the web workspace, download its saved Markdown brief and use it with your own coding agent.', href: '/guide/work-with-your-agent', action: 'Work from a brief' },
] as const;

export function searchDocumentation(query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => terms.every((term) => text.toLowerCase().includes(term));
  return {
    guides: GUIDE_SECTIONS.filter((section) => matches([
      section.title, section.short, section.lede, ...section.needs, ...section.limits,
      ...section.steps.flatMap((step) => [step.title, step.body, step.note ?? '']),
    ].join(' '))),
    tools: TANDUNA_MCP_TOOLS.filter((tool) => matches(`${tool.name} ${tool.title} ${tool.description} MCP`)),
  };
}

function link(label: string, href: string): string {
  return `[${label}](${href.startsWith('/') ? DOCS_ORIGIN + href : href})`;
}

export function docsIndexMarkdown(): string {
  return [
    '# Tanduna',
    '> Give your ideas a team. Public open-source projects, community decisions and saved task briefs for your coding agent.',
    '## Start here',
    link('Documentation and search', '/docs'),
    link('Full guide and MCP tool reference in Markdown', '/llms-full.txt'),
    ...DOCS_QUICKSTART.map((step) => `- ${link(step.title, step.href)}: ${step.body}`),
    '## Guides',
    ...GUIDE_SECTIONS.map((section) => `- ${link(section.title, guideHref(section.slug))}: ${section.short}`),
    '## MCP',
    MCP_STATUS,
    `Endpoint: ${DOCS_ORIGIN}/api/mcp. Use tools/list for the current tool schemas.`,
    link('MCP setup and limitations', '/guide/connect-through-mcp'),
    '## Product boundaries',
    BETA_POLICY,
    'Campaigns require a public GitHub repository and an established open-source license. Public Tanduna visibility alone is insufficient. Capacity pledging, automatic execution and confirmed-contribution voting credit are upcoming.',
    'GitHub remains the authority for code, branches, pull requests, reviews, checks and releases. A downloaded brief is an instruction, not proof of model execution or accepted work.',
  ].join('\n\n') + '\n';
}

function guideMarkdown(section: GuideSectionData): string {
  return [
    `## ${section.title}`,
    `Canonical guide: ${link(section.title, guideHref(section.slug))}`,
    section.lede,
    '### Before you start',
    section.needs.map((need) => `- ${need}`).join('\n'),
    ...section.steps.map((step, index) => [
      `### ${index + 1}. ${step.title}${step.upcoming ? ' — Upcoming' : step.beta ? ' — Beta' : ''}`,
      step.body,
      step.note ?? '',
      step.action ? link(step.action.label, step.action.href) : '',
      ...(step.secondaryActions ?? []).map((action) => link(action.label, action.href)),
    ].filter(Boolean).join('\n\n')),
    '### Current limits',
    section.limits.map((limit) => `- ${limit}`).join('\n'),
    ...(section.extra === 'mcp-setup' ? ['### Helper commands', MCP_SETUP] : []),
    'Examples and interactive setup details are available in the canonical guide above.',
  ].join('\n\n');
}

export function docsFullMarkdown(): string {
  return [
    docsIndexMarkdown().trim(),
    ...GUIDE_SECTIONS.map(guideMarkdown),
    '## MCP tool reference',
    MCP_STATUS,
    'These definitions come from the same tool inventory as the endpoint. Read operations return saved product data. Write operations act as your signed-in account under existing product rules; a successful tool result does not imply code execution, GitHub review, release or payment.',
    'Start with tanduna.projects.search, then tanduna.projects.get and tanduna.tasks.list. Use IDs returned by those reads with tanduna.tasks.get or tanduna.tasks.brief. Downloading a brief does not claim the task; claim/release is currently a web interaction.',
    'For updates, read the current task first. tanduna.tasks.update replaces the complete revision fields rather than applying a partial patch. Keep fields you are not changing. It is distinct from the narrower web task editor.',
    'Repository selection, task claims, review evidence, execution, pledges and billing are not exposed by these tools. Direct Codex OAuth login is not an established setup path; use the helper guide for the current beta path.',
    ...TANDUNA_MCP_TOOLS.map((tool) => [
      `### ${tool.name}`,
      `${tool.annotations.readOnlyHint ? 'Read' : 'Write'}: ${tool.description}`,
      'Input schema:',
      '```json\n' + JSON.stringify(tool.inputSchema, null, 2) + '\n```',
    ].join('\n\n')),
  ].join('\n\n') + '\n';
}
