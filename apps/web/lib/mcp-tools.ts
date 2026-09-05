import { isDomainError, type TaskRevisionFields } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';

type JsonObject = Record<string, unknown>;

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonObject;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

export interface McpToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: JsonObject;
  isError?: boolean;
}

interface ToolContext {
  app: AppContract;
  actorId: string;
  saveApp(app: AppContract): Promise<void>;
}

interface RegisteredTool {
  definition: McpToolDefinition;
  mutates: boolean;
  run(context: ToolContext, argumentsValue: unknown): Promise<object>;
}

class ToolInputError extends Error {}

const stringSchema = (description: string, maxLength = 500): JsonObject => ({
  type: 'string',
  description,
  minLength: 1,
  maxLength,
});

const nullableStringSchema = (description: string, maxLength = 500): JsonObject => ({
  description,
  anyOf: [{ type: 'string', maxLength }, { type: 'null' }],
});

const readAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function writeAnnotations({ destructive = false, idempotent = false } = {}) {
  return {
    readOnlyHint: false,
    destructiveHint: destructive,
    idempotentHint: idempotent,
    openWorldHint: false,
  };
}

function objectSchema(properties: JsonObject, required: string[] = []): JsonObject {
  return { type: 'object', properties, required, additionalProperties: false };
}

function record(value: unknown, label = 'arguments'): JsonObject {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ToolInputError(`${label} must be an object`);
  }
  return value as JsonObject;
}

function exactKeys(value: JsonObject, allowed: readonly string[]): void {
  const unexpected = Object.keys(value).find((key) => !allowed.includes(key));
  if (unexpected) throw new ToolInputError(`Unexpected argument: ${unexpected}`);
}

function text(value: unknown, label: string, maxLength = 20_000): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ToolInputError(`${label} must be non-empty text`);
  }
  if (value.length > maxLength) throw new ToolInputError(`${label} is too long`);
  return value;
}

function nullableText(value: unknown, label: string, maxLength = 20_000): string | null {
  if (value === null) return null;
  return text(value, label, maxLength);
}

function stringList(value: unknown, label: string, { nonEmpty = false } = {}): string[] {
  if (!Array.isArray(value) || (nonEmpty && value.length === 0)) {
    throw new ToolInputError(`${label} must be ${nonEmpty ? 'a non-empty' : 'an'} array of strings`);
  }
  return value.map((item, index) => text(item, `${label}[${index}]`, 2_000));
}

function enumValue<T extends string>(value: unknown, label: string, options: readonly T[]): T {
  if (typeof value !== 'string' || !options.includes(value as T)) {
    throw new ToolInputError(`${label} must be one of: ${options.join(', ')}`);
  }
  return value as T;
}

function taskFields(value: unknown): TaskRevisionFields {
  const input = record(value, 'fields');
  const keys = [
    'title', 'goal', 'body', 'acceptanceCriteria', 'repositoryId', 'baseSha',
    'allowedPaths', 'prohibitedPaths', 'requiredCommands', 'networkPolicy',
    'secretScope', 'maxExecutionPermissions', 'expectedArtifactType',
  ] as const;
  exactKeys(input, keys);
  return {
    title: text(input.title, 'fields.title', 300),
    goal: text(input.goal, 'fields.goal'),
    body: text(input.body, 'fields.body', 100_000),
    acceptanceCriteria: stringList(input.acceptanceCriteria, 'fields.acceptanceCriteria', { nonEmpty: true }),
    repositoryId: nullableText(input.repositoryId, 'fields.repositoryId', 500),
    baseSha: nullableText(input.baseSha, 'fields.baseSha', 200),
    allowedPaths: stringList(input.allowedPaths, 'fields.allowedPaths'),
    prohibitedPaths: stringList(input.prohibitedPaths, 'fields.prohibitedPaths'),
    requiredCommands: stringList(input.requiredCommands, 'fields.requiredCommands'),
    networkPolicy: enumValue(input.networkPolicy, 'fields.networkPolicy', ['none', 'restricted', 'full'] as const),
    secretScope: stringList(input.secretScope, 'fields.secretScope'),
    maxExecutionPermissions: stringList(input.maxExecutionPermissions, 'fields.maxExecutionPermissions'),
    expectedArtifactType: nullableText(input.expectedArtifactType, 'fields.expectedArtifactType', 500),
  };
}

const taskFieldsSchema = objectSchema(
  {
    title: stringSchema('Task title.', 300),
    goal: stringSchema('Concrete task objective.', 20_000),
    body: stringSchema('Complete saved work instructions in Markdown.', 100_000),
    acceptanceCriteria: {
      type: 'array', minItems: 1, items: stringSchema('One falsifiable acceptance criterion.', 2_000),
    },
    repositoryId: nullableStringSchema('Saved Tanduna repository identifier, or null.', 500),
    baseSha: nullableStringSchema('Saved base commit, or null.', 200),
    allowedPaths: { type: 'array', items: stringSchema('Allowed repository path.', 2_000) },
    prohibitedPaths: { type: 'array', items: stringSchema('Excluded repository path.', 2_000) },
    requiredCommands: { type: 'array', items: stringSchema('Required validation command.', 2_000) },
    networkPolicy: { type: 'string', enum: ['none', 'restricted', 'full'] },
    secretScope: { type: 'array', items: stringSchema('Permitted secret name.', 2_000) },
    maxExecutionPermissions: { type: 'array', items: stringSchema('Maximum execution permission.', 2_000) },
    expectedArtifactType: nullableStringSchema('Expected result type, or null.', 500),
  },
  [
    'title', 'goal', 'body', 'acceptanceCriteria', 'repositoryId', 'baseSha',
    'allowedPaths', 'prohibitedPaths', 'requiredCommands', 'networkPolicy',
    'secretScope', 'maxExecutionPermissions', 'expectedArtifactType',
  ],
);

const tools: RegisteredTool[] = [
  {
    definition: {
      name: 'tanduna.projects.search',
      title: 'Search Tanduna projects',
      description: 'Find projects visible to the logged-in Tanduna user. An empty query lists the visible discovery set.',
      inputSchema: objectSchema({ query: { type: 'string', maxLength: 200, default: '' } }),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['query']);
      const query = input.query === undefined || input.query === ''
        ? ''
        : text(input.query, 'query', 200);
      return { projects: await app.searchProjects(actorId, query) };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.get',
      title: 'Read a Tanduna project',
      description: 'Read one visible project with its saved campaign story, channels, and members.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200) }, ['projectSlug']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug']);
      const slug = text(input.projectSlug, 'projectSlug', 200);
      const [campaign, workspace] = await Promise.all([
        app.getProjectCampaignContent(slug, actorId),
        app.loadProjectWorkspace(slug, actorId),
      ]);
      return {
        project: campaign.project,
        campaign: { cover: campaign.cover, links: campaign.links, storySections: campaign.storySections },
        channels: workspace.channels,
        members: workspace.members,
      };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.list',
      title: 'List project tasks',
      description: 'List saved task summaries for one project visible to the logged-in user.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200) }, ['projectSlug']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug']);
      return app.listProjectTasks(text(input.projectSlug, 'projectSlug', 200), actorId);
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.get',
      title: 'Read a project task',
      description: 'Read one scoped task, including its current saved revision fields.',
      inputSchema: objectSchema(
        { projectSlug: stringSchema('Project slug.', 200), taskId: stringSchema('Task ID.', 300) },
        ['projectSlug', 'taskId'],
      ),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'taskId']);
      return app.getScopedTask(
        text(input.projectSlug, 'projectSlug', 200),
        text(input.taskId, 'taskId', 300),
        actorId,
      );
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.brief',
      title: 'Get a task work brief',
      description: 'Return the exact downloadable Markdown work brief for the current saved task revision.',
      inputSchema: objectSchema(
        { projectSlug: stringSchema('Project slug.', 200), taskId: stringSchema('Task ID.', 300) },
        ['projectSlug', 'taskId'],
      ),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'taskId']);
      return app.getTaskWorkBrief(
        text(input.projectSlug, 'projectSlug', 200),
        text(input.taskId, 'taskId', 300),
        actorId,
      );
    },
  },
  {
    definition: {
      name: 'tanduna.proposals.list',
      title: 'List project proposals',
      description: 'List saved proposal summaries and poll states for one visible project.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200) }, ['projectSlug']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug']);
      return app.listProjectProposals(text(input.projectSlug, 'projectSlug', 200), actorId);
    },
  },
  {
    definition: {
      name: 'tanduna.proposals.get',
      title: 'Read a proposal poll',
      description: 'Read one scoped proposal with options, saved estimates, votes, and weighted outcome.',
      inputSchema: objectSchema(
        { projectSlug: stringSchema('Project slug.', 200), proposalId: stringSchema('Proposal ID.', 300) },
        ['projectSlug', 'proposalId'],
      ),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'proposalId']);
      return app.getScopedProposalView(
        text(input.projectSlug, 'projectSlug', 200),
        text(input.proposalId, 'proposalId', 300),
        actorId,
      );
    },
  },
  {
    definition: {
      name: 'tanduna.projects.create',
      title: 'Create a Tanduna project',
      description: 'Create one project owned by the logged-in user. This does not create or publish a source repository.',
      inputSchema: objectSchema(
        {
          name: stringSchema('Project name.', 200),
          slug: stringSchema('Project slug.', 200),
          tagline: stringSchema('Short project promise.', 500),
          descriptionMarkdown: stringSchema('Project description in Markdown.', 100_000),
          visibility: { type: 'string', enum: ['PUBLIC', 'UNLISTED', 'PRIVATE'] },
          kind: { type: 'string', enum: ['OPEN_SOURCE', 'COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'] },
          licenseSpdx: nullableStringSchema('Observed SPDX license, or null when not recorded.', 100),
          organizationId: nullableStringSchema('Owning organization ID, or null.', 300),
          category: stringSchema('Project category.', 100),
        },
        ['name', 'slug', 'tagline', 'descriptionMarkdown', 'visibility', 'kind', 'licenseSpdx', 'category'],
      ),
      annotations: writeAnnotations(),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['name', 'slug', 'tagline', 'descriptionMarkdown', 'visibility', 'kind', 'licenseSpdx', 'organizationId', 'category']);
      const project = await app.createProject(actorId, {
        name: text(input.name, 'name', 200),
        slug: text(input.slug, 'slug', 200),
        tagline: text(input.tagline, 'tagline', 500),
        descriptionMarkdown: text(input.descriptionMarkdown, 'descriptionMarkdown', 100_000),
        visibility: enumValue(input.visibility, 'visibility', ['PUBLIC', 'UNLISTED', 'PRIVATE'] as const),
        kind: enumValue(input.kind, 'kind', ['OPEN_SOURCE', 'COMMUNITY_JAM', 'PRIVATE_COMMERCIAL'] as const),
        licenseSpdx: nullableText(input.licenseSpdx, 'licenseSpdx', 100),
        organizationId: input.organizationId === undefined ? null : nullableText(input.organizationId, 'organizationId', 300),
        category: text(input.category, 'category', 100),
      });
      return { project };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.join',
      title: 'Join a Tanduna project',
      description: 'Join one visible community project as the logged-in user using the existing membership rules.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200) }, ['projectSlug']),
      annotations: writeAnnotations({ idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug']);
      const project = await app.getProjectBySlug(text(input.projectSlug, 'projectSlug', 200), actorId);
      const membership = await app.joinCommunity(actorId, project.id);
      return { projectId: project.id, membership: membership ?? null };
    },
  },
  {
    definition: {
      name: 'tanduna.channels.post_message',
      title: 'Post a project message',
      description: 'Post a message to one visible project channel. nonce is required so client retries remain idempotent.',
      inputSchema: objectSchema(
        {
          projectSlug: stringSchema('Project slug.', 200),
          channelId: stringSchema('Channel ID from tanduna.projects.get.', 300),
          body: stringSchema('Message body.', 20_000),
          nonce: stringSchema('Client-generated idempotency nonce.', 300),
        },
        ['projectSlug', 'channelId', 'body', 'nonce'],
      ),
      annotations: writeAnnotations({ idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'channelId', 'body', 'nonce']);
      const channelId = text(input.channelId, 'channelId', 300);
      await app.getScopedChannel(text(input.projectSlug, 'projectSlug', 200), channelId, actorId);
      const message = await app.postMessage(
        actorId,
        channelId,
        text(input.body, 'body', 20_000),
        text(input.nonce, 'nonce', 300),
      );
      return { message };
    },
  },
  {
    definition: {
      name: 'tanduna.proposals.create',
      title: 'Create a project proposal',
      description: 'Create a discussion proposal. Optional poll options are alternatives and start with no estimates or recommendation.',
      inputSchema: objectSchema(
        {
          projectSlug: stringSchema('Project slug.', 200),
          title: stringSchema('Proposal title.', 300),
          body: stringSchema('Proposal body.', 100_000),
          pollOptions: {
            type: 'array',
            minItems: 2,
            items: objectSchema(
              {
                key: stringSchema('Stable option key using letters, digits, underscore, or hyphen.', 64),
                label: stringSchema('Option label.', 300),
                explanation: stringSchema('What this alternative means.', 5_000),
                risks: { type: 'array', items: stringSchema('Known risk.', 2_000) },
              },
              ['key', 'label', 'explanation', 'risks'],
            ),
          },
        },
        ['projectSlug', 'title', 'body'],
      ),
      annotations: writeAnnotations(),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'title', 'body', 'pollOptions']);
      const project = await app.getProjectBySlug(text(input.projectSlug, 'projectSlug', 200), actorId);
      let poll;
      if (input.pollOptions !== undefined) {
        if (!Array.isArray(input.pollOptions) || input.pollOptions.length < 2) {
          throw new ToolInputError('pollOptions must contain at least two alternatives');
        }
        poll = {
          options: input.pollOptions.map((raw, index) => {
            const option = record(raw, `pollOptions[${index}]`);
            exactKeys(option, ['key', 'label', 'explanation', 'risks']);
            return {
              key: text(option.key, `pollOptions[${index}].key`, 64),
              label: text(option.label, `pollOptions[${index}].label`, 300),
              explanation: text(option.explanation, `pollOptions[${index}].explanation`, 5_000),
              estimatedTokens: null,
              estimatedDeveloperMinutes: null,
              risks: stringList(option.risks, `pollOptions[${index}].risks`),
            };
          }),
          advisory: null,
        };
      }
      const proposal = await app.createProposal(
        actorId,
        project.id,
        text(input.title, 'title', 300),
        text(input.body, 'body', 100_000),
        poll,
      );
      return { proposal };
    },
  },
  {
    definition: {
      name: 'tanduna.proposals.open_vote',
      title: 'Open proposal voting',
      description: 'Move one scoped discussion proposal into voting using the existing maintainer rules.',
      inputSchema: objectSchema(
        { projectSlug: stringSchema('Project slug.', 200), proposalId: stringSchema('Proposal ID.', 300) },
        ['projectSlug', 'proposalId'],
      ),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'proposalId']);
      const scoped = await app.getScopedProposal(
        text(input.projectSlug, 'projectSlug', 200),
        text(input.proposalId, 'proposalId', 300),
        actorId,
      );
      return { proposal: await app.openVote(actorId, scoped.proposal.id) };
    },
  },
  {
    definition: {
      name: 'tanduna.proposals.vote',
      title: 'Vote on a proposal option',
      description: 'Record or replace the logged-in user\'s vote for one saved option key on an open proposal.',
      inputSchema: objectSchema(
        {
          projectSlug: stringSchema('Project slug.', 200),
          proposalId: stringSchema('Proposal ID.', 300),
          optionKey: stringSchema('Existing poll option key.', 64),
        },
        ['projectSlug', 'proposalId', 'optionKey'],
      ),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'proposalId', 'optionKey']);
      const scoped = await app.getScopedProposal(
        text(input.projectSlug, 'projectSlug', 200),
        text(input.proposalId, 'proposalId', 300),
        actorId,
      );
      const optionKey = text(input.optionKey, 'optionKey', 64);
      await app.vote(actorId, scoped.proposal.id, optionKey);
      return { proposalId: scoped.proposal.id, optionKey, recorded: true };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.create',
      title: 'Create a project task',
      description: 'Create an unpublished maintainer draft with saved task fields. The web publication flow must review and approve it before it is available to collaborators.',
      inputSchema: objectSchema(
        { projectSlug: stringSchema('Project slug.', 200), fields: taskFieldsSchema },
        ['projectSlug', 'fields'],
      ),
      annotations: writeAnnotations(),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'fields']);
      const project = await app.getProjectBySlug(text(input.projectSlug, 'projectSlug', 200), actorId);
      return { task: await app.createTask(actorId, project.id, taskFields(input.fields)) };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.claim',
      title: 'Claim a task',
      description: 'Claim an available published or legacy-unreviewed task as the signed-in member, with an optional coordination note. This records who is working; it does not execute work or prove a model was used.',
      inputSchema: objectSchema(
        { taskId: stringSchema('Task ID returned by a task read.', 300), note: nullableStringSchema('Optional coordination note, or null.', 280) },
        ['taskId'],
      ),
      annotations: writeAnnotations({ idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['taskId', 'note']);
      let note: string | null = null;
      if (input.note !== undefined && input.note !== null) {
        if (typeof input.note !== 'string' || input.note.length > 280) {
          throw new ToolInputError('note must be text with at most 280 characters, or null');
        }
        note = input.note;
      }
      return { task: await app.claimTask(actorId, text(input.taskId, 'taskId', 300), note) };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.release',
      title: 'Release a task claim',
      description: 'Release a saved task claim under the existing claimant or maintainer rules. Returns the saved task or a minimal release receipt when the task can no longer be read. This does not accept completed work.',
      inputSchema: objectSchema({ taskId: stringSchema('Previously returned task ID.', 300) }, ['taskId']),
      annotations: writeAnnotations(),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['taskId']);
      return { task: await app.releaseTaskClaim(actorId, text(input.taskId, 'taskId', 300)) };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.update',
      title: 'Replace a task revision',
      description: 'Replace all saved fields of an editable scoped task. Submitted and published task plans are immutable; create a new draft for a different plan. This creates a new revision and can invalidate existing execution pledges.',
      inputSchema: objectSchema(
        {
          projectSlug: stringSchema('Project slug.', 200),
          taskId: stringSchema('Task ID.', 300),
          fields: taskFieldsSchema,
        },
        ['projectSlug', 'taskId', 'fields'],
      ),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'taskId', 'fields']);
      const scoped = await app.getScopedTask(
        text(input.projectSlug, 'projectSlug', 200),
        text(input.taskId, 'taskId', 300),
        actorId,
      );
      return { task: await app.updateTask(actorId, scoped.task.id, taskFields(input.fields)) };
    },
  },
];

const byName = new Map(tools.map((tool) => [tool.definition.name, tool]));

export const TANDUNA_MCP_TOOLS: readonly McpToolDefinition[] = tools.map((tool) => tool.definition);

function success(value: object): McpToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value as JsonObject,
    isError: false,
  };
}

function failure(message: string): McpToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

export async function callTandunaMcpTool(
  name: string,
  argumentsValue: unknown,
  context: ToolContext,
): Promise<McpToolResult | null> {
  const tool = byName.get(name);
  if (!tool) return null;
  try {
    const result = await tool.run(context, argumentsValue);
    if (tool.mutates) await context.saveApp(context.app);
    return success(result);
  } catch (error) {
    if (error instanceof ToolInputError) return failure(error.message);
    if (isDomainError(error)) {
      const message = error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN'
        ? 'The requested project or item is unavailable to this Tanduna user.'
        : error.message;
      return failure(`${error.code}: ${message}`);
    }
    return failure('Tanduna could not complete this tool call. No success was recorded.');
  }
}
