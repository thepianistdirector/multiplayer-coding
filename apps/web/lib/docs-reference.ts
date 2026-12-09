import { MCP_CONNECT_COMMANDS, MCP_CHECK_COMMAND, MCP_CONNECTION_CHECK, MCP_CLIENT_SESSIONS, MCP_TASK_DISCOVERY, MCP_NEEDS_GUIDANCE, MCP_WRITE_RECOVERY, MCP_RECOVERY } from './mcp-guide-content';
import { AGENT_SETUP_BRIEF } from './agent-setup-brief';
import { GUIDE_SECTIONS, GUIDE_GLOSSARY, PREPARED_PROJECTS, PREPARED_PROJECTS_LICENSE, CREATOR_PLAN_QUOTE, guideHref, type GuideSectionData } from '../components/tanduna/GuideContent';
import { MCP_DEPRECATED_ARGUMENTS, TANDUNA_MCP_TOOLS } from './mcp-tools';

export const DOCS_ORIGIN = 'https://tanduna.com';
export const MCP_STATUS = `Connect Codex or Claude Code by adding the Tanduna MCP endpoint to your client and signing in through Tanduna’s page in your browser. The current catalogue contains ${TANDUNA_MCP_TOOLS.length} scoped tools. Confirm the connection inside your chosen client before relying on it.`;
/** One argument name per concept across every MCP tool (TD-106). */
export const MCP_ARGUMENT_NAMES: readonly { name: string; meaning: string }[] = [
  { name: 'projectSlug', meaning: 'the project, including the slug of a new project' },
  { name: 'taskId', meaning: 'a quest' },
  { name: 'expectedRevision', meaning: 'the revision of the quest (or need) you last read' },
  { name: 'expectedDraftRevision', meaning: 'the revision of the plan draft you last read' },
  { name: 'expectedModelRequirement', meaning: "a quest's permitted models exactly as you last read them" },
  { name: 'proposalId', meaning: 'a poll' },
  { name: 'publicationId', meaning: 'a submitted plan' },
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

export const BETA_POLICY = 'During beta, everyone may create unlimited public and private projects for free. Public projects created during beta stay free after it. Reading, joining, discussing and voting are free. Creator plans for publishing after beta are on the pricing page; nothing is charged during beta.';
const MCP_SETUP = [
  'Create your Tanduna account and choose your username on the website first. Then add the endpoint to your client and sign in through your browser:',
  '```sh\n' + MCP_CONNECT_COMMANDS.join('\n') + '\n```',
  'Check the connection:\n\n```sh\n' + MCP_CHECK_COMMAND + '\n```',
  MCP_CONNECTION_CHECK,
  MCP_CLIENT_SESSIONS,
  'Tanduna uses standard MCP authorization: the endpoint publishes its protected-resource metadata, and your client registers itself and signs in with PKCE through Tanduna’s sign-in service. Tanduna sign-in does not sign into your agent provider, link accounts or connect a repository.',
  ...MCP_RECOVERY.map(item => `- **${item.problem}:** ${item.action}`),
].join('\n\n');

export const DOCS_QUICKSTART = [
  { title: 'Find your project', body: 'Explore public projects, read their plans and join one to participate.', href: '/explore', action: 'Explore projects' },
  { title: 'Choose how to help', body: 'Find contributor needs, discuss a proposal, vote when its poll is open, or choose a quest with acceptance criteria.', href: '/guide/support-a-project', action: 'Contributor guide' },
  { title: 'Bring your agent', body: 'Connect Codex or Claude Code and sign in through your browser, or download a quest brief and work locally. Claim agreed work through MCP or the workspace.', href: '/guide/connect-through-mcp', action: 'Connect your agent' },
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
    '> Give your ideas a team. Public open-source projects, community decisions and saved quest briefs for your coding agent.',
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
    link('MCP setup and limitations', '/guide/connect-through-mcp'),
    '## Product boundaries',
    BETA_POLICY,
    'Campaigns require a public GitHub repository and an established open-source license. Public Tanduna visibility alone is insufficient, and a private project is not a campaign. Capacity pledging, automatic execution and confirmed-contribution voting credit are upcoming.',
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
    MCP_NEEDS_GUIDANCE,
    MCP_WRITE_RECOVERY,
    '### Argument names',
    mcpArgumentNamesMarkdown(),
    'Downloading a brief does not claim a task. With the person’s authorization, use tanduna.tasks.claim to coordinate work and tanduna.tasks.release when stopping. Read the saved task after an uncertain response before retrying.',
    'Maintainers can prepare a poll-bound named-wave plan with tanduna.task_plans.get_draft and tanduna.task_plans.save_draft. Save requires expectedDraftRevision (null only to create an absent draft); preserve returned wave IDs. After explicit agreement to freeze the saved plan, use tanduna.task_plans.submit_draft with expectedDraftRevision. Submission saves pending textual review, not execution, voting or publication. An actual passing review and exact-option poll approval are still required. Read separate approved plans with tanduna.task_plans.list_published; follow nextCursor using the same limit. After conflict or uncertain persistence, read the saved draft before retrying. Read a submission\'s review with tanduna.task_publications.get. The submitting maintainer reviews it with their own agent: tanduna.task_publications.review_brief returns the fixed instructions, the frozen plan and the output schema; run the review with your own model and record the verdict once with tanduna.task_publications.submit_review, with the person\'s agreement. The plan is shown as self-reviewed with the model you report. The maintainer\'s approval of the exact linked poll option is recorded with tanduna.proposals.decide, again only with the person\'s explicit agreement. When a review requested changes, the submission and its quests stay frozen: tanduna.task_publications.create_correction copies them into a new poll and editable draft to fix and submit again. A submission that cannot publish (review requested changes or failed, or its poll rejected it) can be closed with tanduna.task_publications.withdraw and a reason: its poll and quests are cancelled and it stays as history. tanduna.projects.get returns repository.connectionId, the value tasks use as their repository.',
    'To edit a public campaign story, use tanduna.projects.get and agree on the replacement with the person. Call tanduna.projects.update_story with projectSlug and complete expected/content snapshots: descriptionMarkdown, ordered storySections and links. Preserve the read snapshot exactly, including nulls; after a conflict or uncertain response, reread before retrying. The project.configure capability is required. Story changes do not edit frozen task plans, repository metadata or images.',
    'To rename a project or change its tagline, read tanduna.projects.get, agree on the new text with the person, then call tanduna.projects.update_identity with projectSlug, expected (the name and tagline you read) and content (the new name and tagline, one line each, up to 200 and 500 characters). Only a project owner or admin, or an owner or admin of the owning organization, can save. After a conflict, reread before retrying.',
    'To change a project\'s category, read tanduna.projects.get, agree on the new category with the person, then call tanduna.projects.set_category with projectSlug, expectedCategory (project.category exactly as read) and category (one line, up to 100 characters). The same owners and admins can save. Explore and the quest board filter by it.',
    'To add a project image, commit the image to the connected public GitHub repository and call tanduna.projects.add_image with projectSlug, imageUrl (its raw.githubusercontent.com or github.com blob link; Tanduna downloads it) or imageBase64 (the bytes only, for small images), contentType (image/png, image/jpeg or image/webp), altText and optional caption; cover true puts it first, and the first image is the cover in discovery. Remove one with tanduna.projects.remove_image and the id from tanduna.projects.get. Images are illustrative: no real people, logos or text baked in. The project.configure capability is required.',
    'To publish the long-term roadmap people read first on the Roadmap page, read tanduna.projects.get, then call tanduna.projects.update_roadmap with projectSlug, expectedUpdatedAt (roadmap.updatedAt, or null when none is saved) and the complete roadmap: a plain-language vision, horizons such as 5 years, 3 years and 12 months, and quarters with a status (done, now, next, later). Waves and quests come from published task plans. The project.configure capability is required.',
    'For updates, read the current task first. tanduna.tasks.update replaces the complete revision fields rather than applying a partial patch. Keep fields you are not changing and pass the observed expectedRevision to detect concurrent edits; omitting it retains legacy behavior. It is distinct from the narrower web task editor.',
    'To re-plan, publish the new quests through the normal plan flow, then close each replaced quest with tanduna.tasks.supersede, naming the new published plan: it accepts an unclaimed Backlog or Ready quest with no pledges, runs or build slots, either legacy or from a different published plan, and the old plan shows it as moved. Claimed or started quests never change. Repository selection, starting review providers, code execution, pledges and billing are not exposed by these tools. Published-plan readback includes recorded textual review evidence; it does not prove implemented or completed work.',
    'To take a quest off the board when nothing replaces it (it was built another way, or it is no longer wanted), call tanduna.tasks.close with projectSlug, taskId, expectedRevision from tanduna.tasks.get and a reason; the quest becomes CANCELLED with the reason shown on it, and it is never counted as done. It accepts the same quests as tanduna.tasks.supersede.',
    ...TANDUNA_MCP_TOOLS.map((tool) => [
      `### ${tool.name}`,
      `${tool.annotations.readOnlyHint ? 'Read' : 'Write'}: ${tool.description}`,
      'Input schema:',
      '```json\n' + JSON.stringify(tool.inputSchema, null, 2) + '\n```',
    ].join('\n\n')),
  ].join('\n\n') + '\n';
}
