import { MCP_VERIFICATION, MCP_ENDPOINT, MCP_PLUGINS_URL, MCP_HOSTED_STEPS, MCP_READ_CHECK, MCP_CONNECT_COMMANDS, MCP_CHECK_COMMAND, MCP_CONNECTION_CHECK, MCP_CLIENT_SESSIONS, MCP_TASK_DISCOVERY, MCP_QUEST_PLAN, MCP_WRITE_RECOVERY, MCP_RECOVERY } from './mcp-guide-content';
import { AGENT_SETUP_BRIEF } from './agent-setup-brief';
import { GUIDE_SECTIONS, GUIDE_GLOSSARY, PREPARED_PROJECTS, PREPARED_PROJECTS_LICENSE, CREATOR_PLAN_QUOTE, guideHref, type GuideSectionData } from '../components/tanduna/GuideContent';
import { MCP_DEPRECATED_ARGUMENTS, TANDUNA_MCP_TOOLS } from './mcp-tools';

export const DOCS_ORIGIN = 'https://tanduna.com';
export const MCP_STATUS = `Try the setup for your client by adding the Tanduna MCP endpoint and signing in through Tanduna’s page in your browser. ${MCP_VERIFICATION} The current catalogue contains ${TANDUNA_MCP_TOOLS.length} scoped tools. Confirm the connection inside your chosen client before relying on it.`;
/** One argument name per concept across every MCP tool (TD-106). */
export const MCP_ARGUMENT_NAMES: readonly { name: string; meaning: string }[] = [
  { name: 'projectSlug', meaning: 'the project, including the slug of a new project' },
  { name: 'questId', meaning: 'a quest' },
  { name: 'expectedRevision', meaning: 'the revision of the quest you last read' },
];

export function mcpArgumentNamesMarkdown(): string {
  const deprecated = Object.entries(MCP_DEPRECATED_ARGUMENTS).flatMap(([tool, aliases]) =>
    Object.entries(aliases).map(([old, canonical]) => `- ${tool}: \`${old}\` → \`${canonical}\``),
  );
  return [
    'Every tool uses one name per concept:',
    ...MCP_ARGUMENT_NAMES.map((entry) => `- \`${entry.name}\`: ${entry.meaning}`),
    'Deprecated names still work for one release; send the canonical name instead:',
    ...deprecated,
  ].join('\n');
}

export const BETA_POLICY = 'During beta, everyone may create unlimited public and private projects for free. Public projects created during beta stay free after it. Reading and joining are free. Nothing is charged during beta.';
const MCP_SETUP = [
  'Create your Tanduna account and choose your username on the website first. Use the same account to approve the connection in your browser.',
  '#### ChatGPT and Codex Cloud',
  '[Plugins](' + MCP_PLUGINS_URL + ') · Server URL `' + MCP_ENDPOINT + '`',
  MCP_HOSTED_STEPS.map((step, index) => `${index + 1}. ${step}`).join('\n'),
  '#### Local terminal',
  'Use only the commands for your client. Check existing entries before adding a server.',
  '```sh\n' + MCP_CONNECT_COMMANDS.join('\n') + '\n```',
  'Check the connection:\n\n```sh\n' + MCP_CHECK_COMMAND + '\n```',
  '#### Read-only check in your target session',
  MCP_CONNECTION_CHECK,
  '> ' + MCP_READ_CHECK,
  MCP_CLIENT_SESSIONS,
  'Tanduna uses standard MCP authorization: the endpoint publishes its protected-resource metadata, and your client registers itself and signs in with PKCE through Tanduna’s sign-in service. Tanduna sign-in does not sign into your agent provider, link accounts or connect a repository.',
  ...MCP_RECOVERY.map(item => `- **${item.problem}:** ${item.action}`),
].join('\n\n');

export const DOCS_QUICKSTART = [
  { title: 'Find a project', body: 'Explore public projects and read their roadmaps. You can do this before signing up.', href: '/projects', action: 'Explore projects' },
  { title: 'Claim a quest', body: 'Choose a ready quest. Check the allowed files and acceptance criteria before claiming it.', href: '/quests?open=1', action: 'See ready quests' },
  { title: 'Bring your agent', body: 'Download a brief or connect your coding agent in a terminal or a supported hosted chat.', href: '/docs/connect-through-mcp', action: 'Connect your agent' },
] as const;

export function searchDocumentation(query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => terms.every((term) => text.toLowerCase().includes(term));
  return {
    guides: GUIDE_SECTIONS.filter((section) => matches([
      section.title, section.short, section.lede, ...section.needs, ...section.limits,
      ...section.steps.flatMap((step) => [step.title, step.body, step.note ?? '']),
      section.extra === 'mcp-setup' ? MCP_SETUP : '',
      section.extra === 'prepared-projects' ? PREPARED_PROJECTS.map((project) => `${project.name} ${project.repository} ${PREPARED_PROJECTS_LICENSE}`).join(' ') : '',
      section.extra === 'creator-plans' ? CREATOR_PLAN_QUOTE.map((plan) => `${plan.plan} ${plan.campaigns} ${plan.amount}`).join(' ') : '',
    ].join(' '))),
    tools: TANDUNA_MCP_TOOLS.filter((tool) => matches(`${tool.name} ${tool.title} ${tool.description} MCP ${JSON.stringify(tool.inputSchema)}`)),
    glossary: GUIDE_GLOSSARY.filter((entry) => matches(`${entry.term} ${entry.meaning}`)),
  };
}

function link(label: string, href: string): string {
  return `[${label}](${href.startsWith('/') ? DOCS_ORIGIN + href : href})`;
}

export function docsIndexMarkdown(): string {
  return [
    '# Tanduna',
    '> Give your ideas a team. Public open-source projects with quests your coding agent can build.',
    '## Start here',
    link('Documentation and search', '/docs'),
    link('Full guide and MCP tool reference in Markdown', '/llms-full.txt'),
    ...DOCS_QUICKSTART.map((step) => `- ${link(step.title, step.href)}: ${step.body}`),
    '## Guides',
    ...GUIDE_SECTIONS.map((section) => `- ${link(section.title, guideHref(section.slug))}: ${section.short}`),
    '## Agent setup brief',
    AGENT_SETUP_BRIEF,
    '## MCP',
    MCP_STATUS,
    `Endpoint: ${DOCS_ORIGIN}/api/mcp. Use tools/list for the current tool schemas.`,
    link('MCP setup and limitations', '/docs/connect-through-mcp'),
    '## Product boundaries',
    BETA_POLICY,
    'A campaign needs a public GitHub repository and an established open-source license. Public Tanduna visibility alone is insufficient, and a private project is not a campaign.',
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
    ...(section.extra === 'mcp-setup' ? ['### Connect your client', MCP_SETUP] : []),
    ...(section.extra === 'creator-plans' ? [
      '### What it costs', BETA_POLICY,
      ...CREATOR_PLAN_QUOTE.map((plan) => `- ${plan.plan} (applies to: ${plan.campaigns}): ${plan.amount}.`),
    ] : []),
    'Examples and interactive setup details are available in the canonical guide above.',
  ].join('\n\n');
}

export function docsFullMarkdown(): string {
  return [
    docsIndexMarkdown().trim(),
    ...GUIDE_SECTIONS.map(guideMarkdown),
    '## Public planning projects',
    `These projects publish planning repositories under ${PREPARED_PROJECTS_LICENSE}; this does not claim completed software or capacity execution.`,
    ...PREPARED_PROJECTS.map((project) => `- ${link(project.name, '/projects/' + project.slug)} · [Planning repository](${project.repository})`),
    '## Glossary',
    ...GUIDE_GLOSSARY.map((entry) => `- **${entry.term}**: ${entry.meaning}`),
    '## MCP tool reference',
    MCP_STATUS,
    'These definitions come from the same tool inventory as the endpoint. Read operations return saved product data. Write operations act as your signed-in account under existing product rules; a successful tool result does not imply code execution, GitHub review, release or payment.',
    MCP_TASK_DISCOVERY,
    MCP_QUEST_PLAN,
    MCP_WRITE_RECOVERY,
    '### Argument names',
    mcpArgumentNamesMarkdown(),
    'Downloading a brief does not claim a task. With the person’s authorization, use tanduna.quests.claim to coordinate work and tanduna.quests.release when stopping. Read the quest after an uncertain response before retrying.',
    'Maintainers publish a quest in one step: tanduna.quests.create with publish true, or tanduna.quests.update with publish true for a draft. After an uncertain create, list the project’s quests before creating it again.',
    'tanduna.projects.get and tanduna.projects.create return repository.connectionId, the value quests use as their repository. Publishing needs it: fields.repositoryId is that connection ID or null, never a GitHub repository ID, and publication is refused while the project has no connected repository. A quest published with null is saved with the connection ID. The Gauntlet only confirms quests of public projects.',
    'To change a project, read it with tanduna.projects.get, agree on the change with the person, then call tanduna.projects.update with projectSlug and exactly one of story, identity, category, roadmap, questPlan, addImage or removeImage. Only a project owner or admin can save. After a conflict or an uncertain response, reread before retrying.',
    'story takes expected and content snapshots of descriptionMarkdown, ordered storySections and links; keep the one you read exactly, including nulls. identity takes expected and content, each a name and a tagline (one line each, up to 200 and 500 characters). category takes expected (project.category as read) and content (one line, up to 100 characters); the project list and the quest board filter by it.',
    'To add a project image, commit it to the connected public GitHub repository and send addImage with imageUrl (its raw.githubusercontent.com or github.com blob link; Tanduna downloads it) or imageBase64 (the bytes only, for small images), contentType (image/png, image/jpeg or image/webp), altText and optional caption; cover true puts it first, and the first image is the cover in discovery. removeImage takes the imageId from tanduna.projects.get. Images are illustrative: no real people, logos or text baked in.',
    'For published waves and prerequisites, check capabilities.questPlan on tanduna.projects.get. A direct owner or admin can read with questPlan set to {}. Page with nextOffset as offset and the same version as expectedVersion. Each quest reports editable and available separately.',
    'Preview by sending questPlan with expectedVersion and edits to tanduna.projects.get. Compare the before and after values. Wave keys stay unique across publications. Only an empty wave can be removed. Omit dependsOnQuestIds to keep dependencies, or supply a replacement list. An empty list clears them.',
    'When canSave is true and the person agrees, send identical edits and expectedVersion plus the returned digest as previewDigest in questPlan on tanduna.projects.update. A save verifies stored values in the transaction. Reread after saving or losing a response. On conflict, compare and preview again. Review snapshots and task revisions stay intact.',
    'roadmap publishes the long-term roadmap people read first on the Roadmap page: expectedUpdatedAt (roadmap.updatedAt as read, or null when none is saved) and content, the complete roadmap: a plain-language vision, horizons such as 5 years, 3 years and 12 months, and quarters with a status (done, now, next, later).',
    'To change a quest, read it with tanduna.quests.get, then call tanduna.quests.update with exactly one change. fields replaces every saved field rather than patching, so keep the ones you are not changing and pass the revision you read as expectedRevision; once published, only the title, goal, body and acceptance criteria can change. gauntlet sets the size and line budget. done marks the quest done with the number of its merged pull request.',
    'To take a quest off the board (it was built another way, or it is no longer wanted), call tanduna.quests.update with close: {reason} and expectedRevision; the quest becomes CANCELLED with the reason shown on it, and it is never counted as done. It accepts an unclaimed Backlog or Ready quest; claimed or started quests never change. Repository selection, code execution and billing are not exposed by these tools.',
    ...TANDUNA_MCP_TOOLS.map((tool) => [
      `### ${tool.name}`,
      `${tool.annotations.readOnlyHint ? 'Read' : 'Write'}: ${tool.description}`,
      'Input schema:',
      '```json\n' + JSON.stringify(tool.inputSchema, null, 2) + '\n```',
    ].join('\n\n')),
  ].join('\n\n') + '\n';
}
