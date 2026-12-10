import { DomainError, GAUNTLET_MAX_OVERRIDE, GAUNTLET_REASON_MAX, GAUNTLET_SIZE_CLASSES, isDomainError, normalizeGauntletSettings, TASK_STATUSES, type GauntletSettings, type TaskRevisionFields } from '@multiplayer/domain';
import type { AppContract, InboxQuery, ProjectMedia, ProjectMediaSelection, TaskPublication } from '@multiplayer/server';
import { parseTaskPlanningRequirements, parseUpdateProjectCampaignContentInput, parseUpdateProjectCategoryInput, parseUpdateProjectIdentityInput, parseUpdateProjectRoadmapInput, PROJECT_CAMPAIGN_CONTENT_LIMITS, PROJECT_CATEGORY_MAX, PROJECT_NAME_MAX, PROJECT_TAGLINE_MAX } from '@multiplayer/server';
import { parseMcpTaskModelRequirement, taskModelRequirementSchema, taskPlanningRequirementsSchema } from './mcp-task-planning-schema';

/** Outline caps: a plan may hold 1000 tasks, each depending on all the others. */
const OUTLINE_DEPENDENCIES = 5;
export const OUTLINE_TASKS = { one: 50, list: 10 } as const;

/**
 * A submitted plan as agents read it: the frozen snapshot holds every task's full text, which
 * made one plan tens of thousands of characters. Agents get its binding and a bounded outline
 * (the first tasks in roadmap order, each with its first dependencies and the counts); each
 * task stays readable with tanduna.tasks.get or tanduna.tasks.brief.
 */
export function compactPublication(publication: TaskPublication, taskLimit: number = OUTLINE_TASKS.one) {
  const { snapshot, ...binding } = publication.request;
  return {
    ...publication,
    request: {
      ...binding,
      plan: {
        schemaVersion: snapshot.schemaVersion,
        proposalId: snapshot.approval.proposalId,
        optionKey: snapshot.approval.optionKey,
        title: snapshot.approval.title,
        waves: 'waves' in snapshot ? snapshot.waves : [],
        taskCount: snapshot.tasks.length,
        tasks: snapshot.tasks.slice(0, taskLimit).map((task) => ({
          taskId: task.taskId,
          revision: task.revision,
          title: task.fields.title,
          waveId: 'waveId' in task ? task.waveId : null,
          dependsOnTaskIds: task.dependsOnTaskIds.slice(0, OUTLINE_DEPENDENCIES),
          dependencyCount: task.dependsOnTaskIds.length,
        })),
        moreTasks: Math.max(0, snapshot.tasks.length - taskLimit),
      },
    },
  };
}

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

export interface RegisteredTool {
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

function nonNulText(value: unknown, label: string, maxLength: number): string {
  const parsed = text(value, label, maxLength);
  if (parsed.includes('\0')) throw new ToolInputError(`${label} must not contain NUL`);
  return parsed;
}

function conversationLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100) {
    throw new ToolInputError('limit must be an integer between 1 and 100');
  }
  return value;
}

const inboxStates = ['ALL', 'UNREAD', 'READ', 'ARCHIVED'] as const;
const inboxCategories = ['GENERAL', 'MENTION', 'REPLY', 'PROJECT', 'PROPOSAL', 'TASK', 'REVIEW', 'RELEASE', 'JAM'] as const;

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

function positiveRevision(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new ToolInputError(`${label} must be a positive safe integer`);
  }
  return value;
}

function campaignContentSchema(expected = false): JsonObject {
  const limits = PROJECT_CAMPAIGN_CONTENT_LIMITS;
  const string = (maximum: number, nonBlank = false): JsonObject => ({
    type: 'string',
    ...(!expected ? { maxLength: maximum, ...(nonBlank ? { minLength: 1 } : {}) } : {}),
  });
  return objectSchema({
    descriptionMarkdown: string(limits.descriptionCodepoints),
    storySections: { anyOf: [{ type: 'null' }, {
      type: 'array', ...(!expected ? { maxItems: limits.sections } : {}),
      items: objectSchema({ heading: string(limits.sectionHeadingCodepoints, true), bodyMarkdown: string(limits.sectionBodyCodepoints, true) }, ['heading', 'bodyMarkdown']),
    }] },
    links: { anyOf: [{ type: 'null' }, {
      type: 'array', ...(!expected ? { maxItems: limits.links } : {}),
      items: objectSchema({ label: string(limits.linkLabelCodepoints, true), url: { ...string(limits.linkUrlCodepoints, true), ...(!expected ? { description: 'Absolute HTTP or HTTPS URL.' } : {}) } }, ['label', 'url']),
    }] },
  }, ['descriptionMarkdown', 'storySections', 'links']);
}

function boundedArray<T>(value: unknown, label: string, maximum: number, parse: (item: unknown, index: number) => T): T[] {
  if (!Array.isArray(value) || value.length > maximum) throw new ToolInputError(`${label} must be an array with at most ${maximum} entries`);
  return Array.from(value, parse);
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

// 3 MiB of image bytes, base64-encoded (4 characters per 3 bytes), the same per-image limit as the web upload.
const revisionSchema: JsonObject = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };

const PROJECT_IMAGE_BASE64_LIMIT = Math.ceil((3 * 1024 * 1024) / 3) * 4;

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
      description: 'Read one visible project with its saved campaign story, members, connected GitHub repository, images (position 0 is the cover shown in discovery) and long-term roadmap (roadmap.updatedAt is the expectedUpdatedAt for tanduna.projects.update_roadmap). repository.connectionId is the value for a task\'s repositoryId (tanduna.tasks.update) and for repository.connectionId in tanduna.tasks.set_requirements; repository is null when no repository is connected.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200) }, ['projectSlug']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug']);
      const slug = text(input.projectSlug, 'projectSlug', 200);
      const [campaign, workspace, connection, media, roadmap] = await Promise.all([
        app.getProjectCampaignContent(slug, actorId),
        app.loadProjectWorkspace(slug, actorId),
        app.getProjectRepositoryConnection(slug, actorId),
        app.listProjectMedia(slug, actorId),
        app.getProjectRoadmap(slug, actorId),
      ]);
      return {
        project: campaign.project,
        campaign: { cover: campaign.cover, links: campaign.links, storySections: campaign.storySections },
        members: workspace.members,
        repository: connection
          ? {
              connectionId: connection.id,
              fullName: connection.fullName,
              htmlUrl: connection.htmlUrl,
              defaultBranch: connection.defaultBranch,
              visibility: connection.visibility,
            }
          : null,
        images: media.map(imageView),
        roadmap,
      };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.list',
      title: 'List project tasks',
      description: 'List visible saved task summaries, 25 per page by default (limit up to 100), with optional query, view (open by default, closed or all), status and available filters. Follow page.nextCursor with the same filters and limit; page.reset means a stale cursor restarted at the first page. page.total and totals give the full counts. Summaries say hasPlanningRequirements; tanduna.tasks.get returns one task with its saved planning requirements.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200), limit: { type: 'integer', minimum: 1, maximum: 100 }, cursor: stringSchema('Opaque page.nextCursor; keep all filters and limit unchanged.', 16000), query: { type: 'string', maxLength: 200 }, view: { type: 'string', enum: ['open', 'closed', 'all'] }, status: { type: 'string', enum: TASK_STATUSES }, available: { type: 'boolean' } }, ['projectSlug']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'limit', 'cursor', 'query', 'view', 'status', 'available']);
      const slug = nonNulText(input.projectSlug, 'projectSlug', 200);
      if (input.available !== undefined && typeof input.available !== 'boolean') throw new ToolInputError('available must be a boolean');
      const page = await app.listProjectTaskPage(slug, actorId, {
        pageSize: input.limit === undefined ? 25 : conversationLimit(input.limit),
        ...(input.cursor === undefined ? {} : { cursor: nonNulText(input.cursor, 'cursor', 16000) }),
        ...(input.query === undefined ? {} : { q: input.query === '' ? '' : nonNulText(input.query, 'query', 200) }),
        ...(input.view === undefined ? {} : { view: enumValue(input.view, 'view', ['open', 'closed', 'all'] as const) }),
        ...(input.status === undefined ? {} : { status: enumValue(input.status, 'status', TASK_STATUSES) }),
        ...(input.available === undefined ? {} : { available: input.available as boolean }),
      });
      // Planning requirements were ~40% of a page; tanduna.tasks.get returns them per task.
      return {
        ...page,
        tasks: page.tasks.map(({ planningRequirements, ...task }) => ({ ...task, hasPlanningRequirements: planningRequirements != null })),
      };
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
      name: 'tanduna.tasks.get_requirements',
      title: 'Read saved task planning requirements',
      description: 'Read scoped maintainer planning requirements, current task revision, model instructions and field-specific completeness. Saved observations are host-supplied; completeness is not execution readiness or model attestation.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200), taskId: stringSchema('Task ID.', 300) }, ['projectSlug', 'taskId']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'taskId']);
      const scoped = await app.getScopedTask(text(input.projectSlug, 'projectSlug', 200), text(input.taskId, 'taskId', 300), actorId);
      return app.getTaskPlanningRequirements(actorId, scoped.task.id);
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.set_requirements',
      title: 'Save task planning requirements',
      description: 'Replace or clear planning requirements for an editable maintainer draft without claim, frozen publication or execution history. expectedRevision is mandatory; read again after a conflict. Pass expectedModelRequirement (task.modelRequirement from the same read, including null) to refuse the save if the permitted models changed meanwhile. Incomplete drafts save with specific feedback. The host supplies source observations; callers cannot submit them. This does not attest a model, execute work or approve publication.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200), taskId: stringSchema('Task ID.', 300), expectedRevision: revisionSchema, requirements: taskPlanningRequirementsSchema, expectedModelRequirement: taskModelRequirementSchema }, ['projectSlug', 'taskId', 'expectedRevision', 'requirements']),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'taskId', 'expectedRevision', 'requirements', 'expectedModelRequirement']);
      const expectedRevision = positiveRevision(input.expectedRevision, 'expectedRevision');
      const requirements = parseTaskPlanningRequirements(input.requirements);
      let expectedModelRequirement;
      try {
        expectedModelRequirement = 'expectedModelRequirement' in input ? parseMcpTaskModelRequirement(input.expectedModelRequirement) : undefined;
      } catch (error) {
        throw new ToolInputError((error as Error).message);
      }
      const scoped = await app.getScopedTask(text(input.projectSlug, 'projectSlug', 200), text(input.taskId, 'taskId', 300), actorId);
      await app.setTaskPlanningRequirements(actorId, scoped.task.id, requirements, expectedRevision, expectedModelRequirement);
      return app.getTaskPlanningRequirements(actorId, scoped.task.id);
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.set_model_requirement',
      title: 'Save permitted task model instructions',
      description: 'Replace or clear permitted models and minimum effort on an editable maintainer task. Supply the exact last observed expectedModelRequirement, including null, to reject conflicting changes. The existing setter normalizes these instructions. Align them with saved planning preferences; this does not attest an executed model or change runner authorization.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200), taskId: stringSchema('Task ID.', 300), requirement: taskModelRequirementSchema, expectedModelRequirement: taskModelRequirementSchema }, ['projectSlug', 'taskId', 'requirement', 'expectedModelRequirement']),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'taskId', 'requirement', 'expectedModelRequirement']);
      let requirement, expectedRequirement;
      try {
        requirement = parseMcpTaskModelRequirement(input.requirement);
        expectedRequirement = parseMcpTaskModelRequirement(input.expectedModelRequirement);
      } catch (error) {
        throw new ToolInputError((error as Error).message);
      }
      const scoped = await app.getScopedTask(text(input.projectSlug, 'projectSlug', 200), text(input.taskId, 'taskId', 300), actorId);
      await app.setTaskModelRequirement(actorId, scoped.task.id, requirement, expectedRequirement);
      return app.getTaskPlanningRequirements(actorId, scoped.task.id);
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
      name: 'tanduna.repositories.candidates',
      title: 'List project-creation repository choices',
      description: 'List unexpired repositories authorized through Tanduna\'s browser project-creation flow. Open /app/projects/new to authorize GitHub when no choices are available.',
      inputSchema: objectSchema({}),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, []);
      const candidates = await app.listGitHubRepositoryCandidates(actorId);
      if (candidates.length === 0) {
        throw new ToolInputError('No repository choice is available. Open /app/projects/new to authorize GitHub and choose a repository, then retry.');
      }
      return {
        candidates: candidates.map((candidate) => ({
          id: candidate.id,
          fullName: candidate.fullName,
          visibility: candidate.visibility,
          installationAccount: candidate.installationAccountLogin,
          expiresAt: candidate.expiresAt,
        })),
        projectCreationUrl: '/app/projects/new',
      };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.create',
      title: 'Create a Tanduna project',
      description: 'Create one project atomically with a previously authorized GitHub repository. Read tanduna.repositories.candidates first. Browser uploads may supply only existing ordered media IDs; binary data is not accepted here.',
      inputSchema: objectSchema(
        {
          name: stringSchema('Project name.', 200),
          projectSlug: stringSchema('Slug for the new project.', 200),
          tagline: stringSchema('Short project promise.', 500),
          descriptionMarkdown: stringSchema('Project description in Markdown.', 100_000),
          visibility: { type: 'string', enum: ['PUBLIC', 'UNLISTED', 'PRIVATE'] },
          kind: { type: 'string', enum: ['OPEN_SOURCE', 'PRIVATE_COMMERCIAL'] },
          licenseSpdx: nullableStringSchema('Observed SPDX license, or null when not recorded.', 100),
          category: stringSchema('Project category.', 100),
          repositoryCandidateId: stringSchema('Opaque candidate ID from tanduna.repositories.candidates.', 300),
          orderedMediaIds: {
            type: 'array',
            maxItems: 6,
            uniqueItems: true,
            items: stringSchema('Previously uploaded staged project media ID.', 300),
          },
        },
        ['name', 'projectSlug', 'tagline', 'descriptionMarkdown', 'visibility', 'kind', 'licenseSpdx', 'category', 'repositoryCandidateId'],
      ),
      annotations: writeAnnotations(),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['name', 'projectSlug', 'tagline', 'descriptionMarkdown', 'visibility', 'kind', 'licenseSpdx', 'category', 'repositoryCandidateId', 'orderedMediaIds']);
      const created = await app.createProjectWithRepository(actorId, {
        project: {
          name: text(input.name, 'name', 200),
          slug: text(input.projectSlug, 'projectSlug', 200),
          tagline: text(input.tagline, 'tagline', 500),
          descriptionMarkdown: text(input.descriptionMarkdown, 'descriptionMarkdown', 100_000),
          visibility: enumValue(input.visibility, 'visibility', ['PUBLIC', 'UNLISTED', 'PRIVATE'] as const),
          kind: enumValue(input.kind, 'kind', ['OPEN_SOURCE', 'PRIVATE_COMMERCIAL'] as const),
          licenseSpdx: nullableText(input.licenseSpdx, 'licenseSpdx', 100),
          category: text(input.category, 'category', 100),
        },
        repositoryCandidateId: text(input.repositoryCandidateId, 'repositoryCandidateId', 300),
        orderedMediaIds: input.orderedMediaIds === undefined
          ? []
          : boundedArray(input.orderedMediaIds, 'orderedMediaIds', 6, (item, index) => text(item, `orderedMediaIds[${index}]`, 300)),
      });
      return {
        project: created.project,
        repository: {
          id: created.repository.id,
          provider: created.repository.provider,
          repositoryId: created.repository.providerRepositoryId,
          fullName: created.repository.fullName,
          htmlUrl: created.repository.htmlUrl,
          defaultBranch: created.repository.defaultBranch,
          visibility: created.repository.visibility,
          refreshedAt: created.repository.refreshedAt,
        },
      };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.update_story',
      title: 'Update a public campaign story',
      description: 'Replace the description, ordered story sections and related links of a public project you can configure. Read tanduna.projects.get first: build expected from project.descriptionMarkdown, campaign.storySections and campaign.links, preserving null and array order. Pass the agreed replacement as content. Both complete snapshots are required; a stale snapshot rejects the save. New content has a combined 300000-byte UTF-8 text limit. Empty description, empty arrays or null metadata clear those fields. Story sections override the full description when present; the description still supplies the introduction. This does not change repository, license, cover, tasks or billing. After an uncertain result, read the saved story before retrying.',
      inputSchema: objectSchema({
        projectSlug: stringSchema('Public project slug.', 200),
        expected: { ...campaignContentSchema(true), description: 'Complete prior snapshot from the latest project read; preserve saved bytes and null values.' },
        content: { ...campaignContentSchema(), description: 'Complete replacement approved by the person. Text and array order are preserved.' },
      }, ['projectSlug', 'expected', 'content']),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'expected', 'content']);
      const parsed = parseUpdateProjectCampaignContentInput({ expected: input.expected, content: input.content });
      return { campaign: await app.updateProjectCampaignContent(actorId, text(input.projectSlug, 'projectSlug', 200), parsed) };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.update_identity',
      title: 'Correct a project name and tagline',
      description: 'Project owners and admins replace the project\'s name and tagline. Read tanduna.projects.get first and pass project.name and project.tagline exactly as expected; a changed value rejects the save. content is the agreed replacement: one line each, not blank, name up to 200 and tagline up to 500 characters (Unicode code points). The slug, visibility, story, repository and tasks do not change.',
      inputSchema: objectSchema({
        projectSlug: stringSchema('Project slug.', 200),
        expected: { ...objectSchema({ name: { type: 'string' }, tagline: { type: 'string' } }, ['name', 'tagline']), description: 'project.name and project.tagline from the latest tanduna.projects.get, byte for byte.' },
        content: { ...objectSchema({ name: stringSchema('New project name.', PROJECT_NAME_MAX), tagline: stringSchema('New one-line tagline.', PROJECT_TAGLINE_MAX) }, ['name', 'tagline']), description: 'The replacement the person agreed to.' },
      }, ['projectSlug', 'expected', 'content']),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'expected', 'content']);
      const parsed = parseUpdateProjectIdentityInput({ expected: input.expected, content: input.content });
      const project = await app.updateProjectIdentity(actorId, text(input.projectSlug, 'projectSlug', 200), parsed);
      return { project: { slug: project.slug, name: project.name, tagline: project.tagline } };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.set_category',
      title: 'Change a project category',
      description: 'Project owners and admins replace the project\'s free-text category, which Explore and the quest board filter by. Read tanduna.projects.get first and pass project.category exactly as expectedCategory; a changed value rejects the save. category is the agreed replacement: one line, not blank, up to 100 characters (Unicode code points). Short lowercase words read best, such as games, science or developer tools. Nothing else about the project changes.',
      inputSchema: objectSchema({
        projectSlug: stringSchema('Project slug.', 200),
        expectedCategory: { type: 'string', description: 'project.category from the latest tanduna.projects.get, byte for byte.' },
        category: stringSchema('New project category.', PROJECT_CATEGORY_MAX),
      }, ['projectSlug', 'expectedCategory', 'category']),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'expectedCategory', 'category']);
      const parsed = parseUpdateProjectCategoryInput({ expected: input.expectedCategory, content: input.category });
      const project = await app.updateProjectCategory(actorId, text(input.projectSlug, 'projectSlug', 200), parsed);
      return { project: { slug: project.slug, category: project.category } };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.update_roadmap',
      title: 'Save a project roadmap',
      description: 'Maintainers save the long-term roadmap people read first on the project Roadmap page: a plain-language vision, horizons (for example 5 years, 3 years, 12 months) and quarters with a status (done, now, next, later). The next waves and quests come from published task plans, not from this tool. Read tanduna.projects.get first and pass roadmap.updatedAt as expectedUpdatedAt (null when no roadmap is saved); a stale value is rejected. roadmap replaces the whole roadmap; null removes it. Limits: vision 1200 characters, 4 horizons, 8 quarters, labels 60, themes 120, summaries 800, 8 goals of 240 each.',
      inputSchema: objectSchema({
        projectSlug: stringSchema('Project slug.', 200),
        expectedUpdatedAt: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }], description: 'roadmap.updatedAt from the latest tanduna.projects.get, or null when none is saved.' },
        roadmap: {
          anyOf: [
            objectSchema({
              vision: stringSchema('Where the project is going and what changes for its users, in plain words.', 1200),
              horizons: { type: 'array', maxItems: 4, items: objectSchema({
                label: stringSchema('Horizon, for example "5 years".', 60),
                summary: stringSchema('What the project looks like at that horizon.', 800),
                goals: { type: 'array', maxItems: 8, items: stringSchema('One concrete goal.', 240) },
              }, ['label', 'summary', 'goals']) },
              quarters: { type: 'array', maxItems: 8, items: objectSchema({
                label: stringSchema('Quarter, for example "Q1 · Dec 2026 – Feb 2027".', 60),
                status: { type: 'string', enum: ['done', 'now', 'next', 'later'] },
                theme: stringSchema('The quarter in a few words.', 120),
                summary: { type: 'string', maxLength: 800, description: 'What the quarter delivers for users. May be empty.' },
                goals: { type: 'array', maxItems: 8, items: stringSchema('One concrete goal.', 240) },
              }, ['label', 'status', 'theme', 'summary', 'goals']) },
            }, ['vision', 'horizons', 'quarters']),
            { type: 'null' },
          ],
          description: 'The complete roadmap, or null to remove it.',
        },
      }, ['projectSlug', 'expectedUpdatedAt', 'roadmap']),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'expectedUpdatedAt', 'roadmap']);
      const parsed = parseUpdateProjectRoadmapInput({ expectedUpdatedAt: input.expectedUpdatedAt, roadmap: input.roadmap });
      return { roadmap: await app.updateProjectRoadmap(actorId, text(input.projectSlug, 'projectSlug', 200), parsed) };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.add_image',
      title: 'Add an image to a project',
      description: 'Maintainers add one image to a project they can configure: a PNG, JPEG or WebP of at most 3 MiB, with alt text that describes it. Send exactly one of imageUrl (preferred: a file in this project\'s connected public GitHub repository, as https://raw.githubusercontent.com/<owner>/<repo>/<ref>/<path> or https://github.com/<owner>/<repo>/blob/<ref>/<path>; Tanduna downloads it) or imageBase64 (the bytes, base64-encoded). cover true puts it first (position 0, the cover shown in Explore and on the landing); otherwise it goes last. A project holds at most 6 images (8 MiB in total). Use illustrative images only: no real people, logos or text baked in. Read tanduna.projects.get afterwards to see the saved order.',
      inputSchema: { ...objectSchema({
        projectSlug: stringSchema('Project slug.', 200),
        imageUrl: { type: 'string', description: 'A file in the project\'s connected GitHub repository (raw.githubusercontent.com or github.com blob/raw URL).', maxLength: 2000 },
        imageBase64: { type: 'string', description: 'The image bytes, base64-encoded (no data: prefix). Use imageUrl instead when the image is in the repository.', maxLength: PROJECT_IMAGE_BASE64_LIMIT },
        contentType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp'] },
        altText: { type: 'string', description: 'What the image shows, for people who cannot see it.', minLength: 1, maxLength: 300 },
        caption: { type: 'string', description: 'Optional caption shown with the image.', maxLength: 500 },
        cover: { type: 'boolean', description: 'true makes this the cover (first image).' },
      }, ['projectSlug', 'contentType', 'altText']), oneOf: [{ required: ['imageUrl'], not: { required: ['imageBase64'] } }, { required: ['imageBase64'], not: { required: ['imageUrl'] } }] },
      annotations: writeAnnotations(),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'imageUrl', 'imageBase64', 'contentType', 'altText', 'caption', 'cover']);
      const slug = text(input.projectSlug, 'projectSlug', 200);
      const contentType = enumValue(input.contentType, 'contentType', ['image/png', 'image/jpeg', 'image/webp'] as const);
      // Length and character limits (in code points) are the media service's; the tool only requires real alt text.
      if (typeof input.altText !== 'string' || input.altText.trim().length === 0) throw new ToolInputError('altText must describe the image');
      if (input.caption !== undefined && typeof input.caption !== 'string') throw new ToolInputError('caption must be a string');
      if (input.cover !== undefined && typeof input.cover !== 'boolean') throw new ToolInputError('cover must be a boolean');
      if ((input.imageUrl === undefined) === (input.imageBase64 === undefined)) throw new ToolInputError('Send exactly one of imageUrl or imageBase64');
      let bytes: Uint8Array;
      if (input.imageUrl !== undefined) {
        // Only someone who can configure the project makes the server download anything for it.
        const project = await app.getPublicProject(slug, actorId);
        if (!(await app.capabilitiesFor(actorId, project)).has('project.configure')) throw new DomainError('FORBIDDEN', 'Missing project.configure capability');
        const connection = await app.getProjectRepositoryConnection(slug, actorId);
        bytes = await fetchRepositoryImage(input.imageUrl, connection?.fullName ?? null);
      } else bytes = decodeImageBase64(input.imageBase64);
      const current = await app.listProjectMedia(slug, actorId);
      const staged = await app.createStagedProjectMedia(actorId, { uploadKey: crypto.randomUUID(), bytes, contentType, altText: input.altText, caption: input.caption ?? '', isReference: false });
      const added = selection(staged);
      const kept = current.map(selection);
      let images: ProjectMedia[];
      try {
        images = await app.updateProjectMedia(actorId, slug, { expected: kept, images: input.cover === true ? [added, ...kept] : [...kept, added] });
      } catch (error) {
        // Do not leave the bytes in the actor's staging quota when the project refuses them.
        await app.deleteStagedProjectMedia(actorId, staged.id).catch(() => undefined);
        throw error;
      }
      return { image: imageView(images.find((image) => image.id === staged.id)!), images: images.map(imageView) };
    },
  },
  {
    definition: {
      name: 'tanduna.projects.remove_image',
      title: 'Remove an image from a project',
      description: 'Maintainers remove one image from a project they can configure, by the id that tanduna.projects.get lists. The remaining images keep their order; the next one becomes the cover when the first is removed.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200), imageId: stringSchema('Image id from tanduna.projects.get.', 300) }, ['projectSlug', 'imageId']),
      annotations: writeAnnotations({ destructive: true, idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'imageId']);
      const slug = text(input.projectSlug, 'projectSlug', 200);
      const imageId = text(input.imageId, 'imageId', 300);
      const current = (await app.listProjectMedia(slug, actorId)).map(selection);
      if (!current.some((image) => image.id === imageId)) throw new ToolInputError('No image with that id on this project. Read tanduna.projects.get for the current ids.');
      const images = await app.updateProjectMedia(actorId, slug, { expected: current, images: current.filter((image) => image.id !== imageId) });
      return { images: images.map(imageView) };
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
      name: 'tanduna.inbox.list',
      title: 'Read my Tanduna Inbox',
      description: 'Read saved notifications for the current authenticated person, newest first. Default 50, maximum 100; ALL means non-archived. Reading never marks, archives or schedules.',
      inputSchema: objectSchema({
        state: { type: 'string', enum: inboxStates, default: 'ALL' },
        category: { type: 'string', enum: inboxCategories },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
        cursor: stringSchema('Opaque nextCursor; retain the same state and category while paging.', 2048),
      }, []),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['state', 'category', 'limit', 'cursor']);
      const query: InboxQuery = {};
      if (input.state !== undefined) query.state = enumValue(input.state, 'state', inboxStates);
      if (input.category !== undefined) query.category = enumValue(input.category, 'category', inboxCategories);
      if (input.limit !== undefined) query.limit = conversationLimit(input.limit);
      if (input.cursor !== undefined) query.cursor = nonNulText(input.cursor, 'cursor', 2048);
      return app.queryInbox(actorId, query);
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.create',
      title: 'Create a quest',
      description: 'Create a quest from saved task fields. With publish true it goes straight to the quest board, where anyone can claim it; its paths and proof commands are fixed from then on. Without it the quest is a draft only maintainers can see. Publish only with the person’s agreement.',
      inputSchema: objectSchema(
        {
          projectSlug: stringSchema('Project slug.', 200),
          fields: taskFieldsSchema,
          publish: { type: 'boolean', description: 'true publishes the quest in the same call. Default false.' },
          sizeClass: { type: 'string', enum: [...GAUNTLET_SIZE_CLASSES], description: 'The most lines a pull request may change: S 300, M 600, L 1200. Default M.' },
        },
        ['projectSlug', 'fields'],
      ),
      annotations: writeAnnotations(),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'fields', 'publish', 'sizeClass']);
      if (input.publish !== undefined && typeof input.publish !== 'boolean') {
        throw new ToolInputError('publish must be true or false');
      }
      const sizeClass = GAUNTLET_SIZE_CLASSES.find((size) => size === input.sizeClass);
      if (input.sizeClass !== undefined && !sizeClass) throw new ToolInputError('sizeClass must be S, M or L');
      const project = await app.getProjectBySlug(text(input.projectSlug, 'projectSlug', 200), actorId);
      const options = { publish: input.publish === true, ...(sizeClass ? { sizeClass } : {}) };
      return { task: await app.createTask(actorId, project.id, taskFields(input.fields), options) };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.publish',
      title: 'Publish a draft quest',
      description: 'Put a draft quest on the quest board, where anyone can claim it; its paths and proof commands are fixed from then on. Publishing an already published quest changes nothing. Publish only with the person’s agreement.',
      inputSchema: objectSchema({ taskId: stringSchema('Task ID of the draft.', 300) }, ['taskId']),
      annotations: writeAnnotations({ idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['taskId']);
      return { task: await app.publishQuest(actorId, text(input.taskId, 'taskId', 300)) };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.claim',
      title: 'Claim a task',
      description: 'Claim an open quest as the signed-in person, with an optional coordination note. Claiming a public quest joins the project. A claim lasts 48 hours, longer while its pull request is open, and one person holds at most three per project. A quest opens once every prerequisite in its plan is done or cancelled. This records who is working; it does not execute work or prove a model was used. The result says whether the claimant has a linked GitHub account, which the Gauntlet requires on the pull request.',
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
      const taskId = text(input.taskId, 'taskId', 300);
      // The Gauntlet bounces a pull request whose author is not the claim holder's linked GitHub account.
      // Read first, so a failed lookup never reports an error after the claim was saved.
      const identity = await app.getSourceControlIdentity(actorId);
      const task = await app.claimTask(actorId, taskId, note);
      return identity
        ? { task, githubAccount: { login: identity.login } }
        : {
            task,
            githubAccount: null,
            nextStep:
              'Link your GitHub account in Profile settings (/app/settings/profile on this Tanduna site) before opening the pull request. The Gauntlet bounces a pull request whose author is not the GitHub account linked by the claim holder.',
          };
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
      description: 'Replace all saved fields of an editable scoped task. A published quest nobody has claimed or started may be edited; its reviewed plan record keeps the original text and marks the quest as edited after review. Submitted (under review), claimed or started quests are immutable; create a new quest for different work. This creates a new revision and can invalidate existing execution pledges. New clients should supply expectedRevision from their last read to reject stale replacements; omission retains the older update behavior.',
      inputSchema: objectSchema(
        {
          projectSlug: stringSchema('Project slug.', 200),
          taskId: stringSchema('Task ID.', 300),
          fields: taskFieldsSchema,
          expectedRevision: revisionSchema,
        },
        ['projectSlug', 'taskId', 'fields'],
      ),
      annotations: writeAnnotations({ destructive: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value);
      exactKeys(input, ['projectSlug', 'taskId', 'fields', 'expectedRevision']);
      const scoped = await app.getScopedTask(
        text(input.projectSlug, 'projectSlug', 200),
        text(input.taskId, 'taskId', 300),
        actorId,
      );
      const fields = taskFields(input.fields);
      const task = input.expectedRevision === undefined
        ? await app.updateTask(actorId, scoped.task.id, fields)
        : await app.updateTask(actorId, scoped.task.id, fields, positiveRevision(input.expectedRevision, 'expectedRevision'));
      return { task };
    },
  },
  {
    definition: {
      name: 'tanduna.task_plans.list_published',
      title: 'List published task plans',
      description: 'Read separate immutable published plans for one visible project, newest publication first. Each plan keeps its own wave order; do not merge them into a global wave registry or infer executed/completed work. Each plan carries request.plan, a bounded outline: waves, taskCount, the first 10 tasks in roadmap order (ID, title, wave, first 5 dependencies and dependencyCount) and moreTasks; read any task with tanduna.tasks.get. Follow nextCursor with the same limit; reset means an invalid or changed cursor restarted the first page.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200), limit: { type: 'integer', minimum: 1, maximum: 25, default: 10 }, cursor: stringSchema('Opaque nextCursor from the previous page using the same project and limit.', 4096) }, ['projectSlug']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'limit', 'cursor']);
      const slug = text(input.projectSlug, 'projectSlug', 200);
      const limit = input.limit === undefined ? undefined : positiveRevision(input.limit, 'limit');
      if (limit !== undefined && limit > 25) throw new ToolInputError('limit must be at most 25');
      const cursor = input.cursor === undefined ? undefined : text(input.cursor, 'cursor', 4096);
      const page = await app.listPublishedTaskPlans(slug, actorId, { ...(limit === undefined ? {} : { limit }), ...(cursor === undefined ? {} : { cursor }) });
      return { ...page, plans: page.plans.map((plan) => compactPublication(plan, OUTLINE_TASKS.list)) };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.supersede',
      title: 'Move an open quest to a newer published plan',
      description: 'Close one unclaimed, unstarted quest (Backlog or Ready) because a different, already published plan replaces it. Take the plan\'s publication ID from tanduna.task_plans.list_published. The old quest becomes CANCELLED with a record naming the replacement plan; its text stays as history and the old plan shows it as moved. A claimed or started quest is never changed. Pass expectedRevision from your last read (tanduna.tasks.get); a changed quest is refused. Repeating the call with the same plan and reason returns the same record. Obtain the user\'s agreement before calling.',
      inputSchema: objectSchema({
        projectSlug: stringSchema('Project slug.', 200),
        taskId: stringSchema('Quest (task) ID to close.', 160),
        expectedRevision: { type: 'integer', minimum: 1, description: 'Task revision from your last read.' },
        replacementPublicationId: stringSchema('Publication ID of the published plan that replaces this quest (tanduna.task_plans.list_published).', 160),
        reason: stringSchema('Why the quest moves, for the record (1 to 2000 characters).', 2000),
      }, ['projectSlug', 'taskId', 'expectedRevision', 'replacementPublicationId', 'reason']),
      annotations: writeAnnotations({ destructive: true, idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'taskId', 'expectedRevision', 'replacementPublicationId', 'reason']);
      const slug = text(input.projectSlug, 'projectSlug', 200);
      if (!Number.isSafeInteger(input.expectedRevision) || (input.expectedRevision as number) < 1) throw new ToolInputError('expectedRevision must be a positive integer');
      const { task } = await app.getScopedTask(slug, text(input.taskId, 'taskId', 160), actorId);
      if (task.revision !== input.expectedRevision) throw new DomainError('CONFLICT', `The quest is at revision ${task.revision}. Read it again with tanduna.tasks.get before superseding.`);
      if (task.status !== 'BACKLOG' && task.status !== 'READY' && !task.supersession) throw new DomainError('INVALID_STATE', 'Claimed or started quests cannot be superseded; only an open (Backlog or Ready) quest can.');
      const saved = await app.supersedeLegacyTask(actorId, slug, {
        taskId: task.id,
        expected: { revisionId: task.revisionId, revisionHash: task.revisionHash, status: task.supersession?.previousStatus ?? (task.status as 'BACKLOG' | 'READY'), modelRequirement: task.modelRequirement },
        replacementPublicationId: text(input.replacementPublicationId, 'replacementPublicationId', 160),
        reason: text(input.reason, 'reason', 2000),
      });
      return { task: { id: saved.id, status: saved.status, revision: saved.revision, supersession: saved.supersession } };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.close',
      title: 'Close an open quest without a replacement',
      description: 'Take one unclaimed, unstarted quest (Backlog or Ready) off the board when no newer plan replaces it: it was built another way, or it is no longer wanted. The quest becomes CANCELLED with a closure record holding your reason; its text stays as history, nobody can claim it, and it is never counted as done or shown on a profile Record. To move a quest into a newer plan, use tanduna.tasks.supersede instead. A claimed or started quest is never changed. Pass expectedRevision from your last read (tanduna.tasks.get); a quest whose revision changed is refused. Repeating the call with the same reason returns the same record. Obtain the user\'s agreement before calling.',
      inputSchema: objectSchema({
        projectSlug: stringSchema('Project slug.', 200),
        taskId: stringSchema('Quest (task) ID to close.', 160),
        expectedRevision: { type: 'integer', minimum: 1, description: 'Task revision from your last read.' },
        reason: stringSchema('Why the quest closes, shown on the quest (1 to 2000 characters), for example "Already built in #131".', 2000),
      }, ['projectSlug', 'taskId', 'expectedRevision', 'reason']),
      annotations: writeAnnotations({ destructive: true, idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'taskId', 'expectedRevision', 'reason']);
      const slug = text(input.projectSlug, 'projectSlug', 200);
      if (!Number.isSafeInteger(input.expectedRevision) || (input.expectedRevision as number) < 1) throw new ToolInputError('expectedRevision must be a positive integer');
      const { task } = await app.getScopedTask(slug, text(input.taskId, 'taskId', 160), actorId);
      if (task.revision !== input.expectedRevision) throw new DomainError('CONFLICT', `The quest is at revision ${task.revision}. Read it again with tanduna.tasks.get before closing.`);
      if (task.status !== 'BACKLOG' && task.status !== 'READY' && !task.supersession) throw new DomainError('INVALID_STATE', 'Claimed or started quests cannot be closed; only an open (Backlog or Ready) quest can.');
      const saved = await app.closeQuest(actorId, slug, {
        taskId: task.id,
        expected: { revisionId: task.revisionId, revisionHash: task.revisionHash, status: task.supersession?.previousStatus ?? (task.status as 'BACKLOG' | 'READY'), modelRequirement: task.modelRequirement },
        reason: text(input.reason, 'reason', 2000),
      });
      return { task: { id: saved.id, status: saved.status, revision: saved.revision, supersession: saved.supersession } };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.get_gauntlet',
      title: 'Read a quest\'s Gauntlet rules',
      description: 'Read the Gauntlet rules for one quest (size class and changed-line budget) and its recent pull request verdicts.',
      inputSchema: objectSchema({ projectSlug: stringSchema('Project slug.', 200), taskId: stringSchema('Task ID.', 300) }, ['projectSlug', 'taskId']),
      annotations: readAnnotations,
    },
    mutates: false,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'taskId']);
      return { gauntlet: await app.getQuestGauntlet(text(input.projectSlug, 'projectSlug', 200), text(input.taskId, 'taskId', 300), actorId) };
    },
  },
  {
    definition: {
      name: 'tanduna.tasks.set_gauntlet',
      title: 'Set a quest\'s Gauntlet rules',
      description: 'Maintainers set the Gauntlet size class for one quest (S 300, M 600 or L 1200 changed lines) and an optional changed-line budget, or pass settings null to reset to the default. A budget above the size class is how plan review accepts a bigger quest: it needs budgetReason, one line saying why. Going over the budget never bounces a pull request; the Gauntlet warns the reviewer and quotes the pull request\'s "## Size justification" section.',
      inputSchema: objectSchema({
        projectSlug: stringSchema('Project slug.', 200),
        taskId: stringSchema('Task ID.', 300),
        settings: {
          anyOf: [
            { type: 'object', additionalProperties: false, required: ['sizeClass'], properties: { sizeClass: { type: 'string', enum: ['S', 'M', 'L'] }, maxChangedLines: { anyOf: [{ type: 'integer', minimum: 1, maximum: GAUNTLET_MAX_OVERRIDE }, { type: 'null' }], description: 'Changed-line budget; omit or null for the size class default.' }, budgetReason: { anyOf: [{ type: 'string', minLength: 1, maxLength: GAUNTLET_REASON_MAX }, { type: 'null' }], description: 'One line: why this quest may be bigger than its size class. Required when maxChangedLines is above the class budget.' } } },
            { type: 'null' },
          ],
          description: 'New rules, or null to reset to the default.',
        },
      }, ['projectSlug', 'taskId', 'settings']),
      annotations: writeAnnotations({ idempotent: true }),
    },
    mutates: true,
    async run({ app, actorId }, value) {
      const input = record(value); exactKeys(input, ['projectSlug', 'taskId', 'settings']);
      let settings: GauntletSettings | null = null;
      if (input.settings !== null) {
        const raw = record(input.settings); exactKeys(raw, ['sizeClass', 'maxChangedLines', 'budgetReason']);
        settings = normalizeGauntletSettings(raw);
        if (!settings) throw new ToolInputError(`settings needs sizeClass S, M or L, maxChangedLines omitted, null or an integer from 1 to ${GAUNTLET_MAX_OVERRIDE}, and budgetReason omitted, null or one line of up to ${GAUNTLET_REASON_MAX} characters`);
      }
      return { gauntlet: await app.setQuestGauntletSettings(actorId, text(input.projectSlug, 'projectSlug', 200), text(input.taskId, 'taskId', 300), settings) };
    },
  },
];


/**
 * One name per concept across tools (TD-106). A project is projectSlug, a quest is taskId, its
 * revision expectedRevision and its permitted models expectedModelRequirement. A tool that used
 * another name still accepts it for one release: its schema lists the old name as deprecated, and the
 * call is read as if it had used the canonical name.
 */
export const MCP_DEPRECATED_ARGUMENTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'tanduna.projects.create': { slug: 'projectSlug' },
  'tanduna.tasks.set_model_requirement': { expectedRequirement: 'expectedModelRequirement' },
};

function canonicalArguments(value: unknown, aliases: Readonly<Record<string, string>>): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const input: JsonObject = { ...(value as JsonObject) };
  for (const [old, canonical] of Object.entries(aliases)) {
    if (!(old in input)) continue;
    if (canonical in input) throw new ToolInputError(`Send ${canonical} only; ${old} is its deprecated name`);
    input[canonical] = input[old];
    delete input[old];
  }
  return input;
}

for (const tool of tools) {
  const aliases = MCP_DEPRECATED_ARGUMENTS[tool.definition.name];
  if (!aliases) continue;
  const schema = tool.definition.inputSchema as JsonObject & { properties: JsonObject; required: string[] };
  const exactlyOne: JsonObject[] = [];
  for (const [old, canonical] of Object.entries(aliases)) {
    schema.properties[old] = { ...(schema.properties[canonical] as JsonObject), deprecated: true, description: `Deprecated name of ${canonical}; send ${canonical}. Accepted for one release.` };
    // A client that validates against tools/list must still let a call with only the old name through.
    if (schema.required.includes(canonical)) {
      schema.required = schema.required.filter((key) => key !== canonical);
      exactlyOne.push({ oneOf: [{ required: [canonical] }, { required: [old] }] });
    }
  }
  if (exactlyOne.length) schema.allOf = exactlyOne;
  const run = tool.run;
  tool.run = (context, value) => run(context, canonicalArguments(value, aliases));
}

const byName = new Map(tools.map((tool) => [tool.definition.name, tool]));

export const TANDUNA_MCP_TOOLS: readonly McpToolDefinition[] = tools.map((tool) => tool.definition);

const PROJECT_IMAGE_BYTE_LIMIT = 3 * 1024 * 1024;

/**
 * Download one image from the project's own connected GitHub repository. Only raw.githubusercontent.com
 * (or a github.com blob/raw link rewritten to it) under that owner/repo is fetched: no other host, no
 * credentials, query, port or redirect, at most 3 MiB, 15 s. The media service then checks the bytes.
 */
export async function fetchRepositoryImage(value: unknown, repositoryFullName: string | null): Promise<Uint8Array> {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2000) throw new ToolInputError('imageUrl must be a GitHub file URL');
  if (!repositoryFullName) throw new ToolInputError('imageUrl needs a connected GitHub repository; use imageBase64 instead');
  // Check the text as written: URL getters hide an explicit :443 and an empty ? or #.
  const written = /^https:\/\/(raw\.githubusercontent\.com|github\.com)(\/[^?#\s]*)$/i.exec(value);
  if (!written) throw new ToolInputError('imageUrl must be a plain https GitHub file URL (no port, credentials, query or fragment)');
  let url: URL;
  try { url = new URL(value); } catch { throw new ToolInputError('imageUrl is not a valid URL'); }
  if (url.hostname !== written[1]?.toLowerCase()) throw new ToolInputError('imageUrl must be a plain https GitHub file URL (no port, credentials, query or fragment)');
  const parts = url.pathname.split('/').filter((part) => part.length > 0);
  let owner: string | undefined, repo: string | undefined, rest: string[];
  if (url.hostname === 'raw.githubusercontent.com') [owner, repo, ...rest] = parts;
  else if (url.hostname === 'github.com' && (parts[2] === 'blob' || parts[2] === 'raw')) { [owner, repo] = parts; rest = parts.slice(3); }
  else throw new ToolInputError('imageUrl must be on raw.githubusercontent.com or a github.com blob/raw link');
  const decodes = (part: string) => { try { return decodeURIComponent(part); } catch { return null; } };
  if (!owner || !repo || rest.length < 2 || rest.some((part) => { const plain = decodes(part); return plain === null || plain === '.' || plain === '..' || plain.includes('/'); }))
    throw new ToolInputError('imageUrl must name a file: <owner>/<repo>/<ref>/<path>');
  if (`${owner}/${repo}`.toLowerCase() !== repositoryFullName.toLowerCase())
    throw new ToolInputError(`imageUrl must be in this project's repository (${repositoryFullName})`);
  const target = `https://raw.githubusercontent.com/${owner}/${repo}/${rest.join('/')}`;
  let response: Response;
  try {
    // Workers reject redirect: 'error'; 'manual' returns the 3xx, which the status check below refuses.
    response = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { accept: 'image/*' } });
  } catch {
    throw new ToolInputError('Could not download imageUrl (the repository must be public and the file must exist)');
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new ToolInputError(`Could not download imageUrl (HTTP ${response.status}); the repository must be public and the file must exist`);
  }
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > PROJECT_IMAGE_BYTE_LIMIT) {
    await response.body.cancel().catch(() => undefined);
    throw new ToolInputError('The image is larger than 3 MiB. Compress or resize it.');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let read: ReadableStreamReadResult<Uint8Array>;
    try {
      read = await reader.read();
    } catch {
      // A timeout or disconnect mid-body: nothing was staged, so say so instead of an unknown outcome.
      throw new ToolInputError('Could not download imageUrl (the download was interrupted)');
    }
    const { done, value: chunk } = read;
    if (done) break;
    size += chunk.byteLength;
    if (size > PROJECT_IMAGE_BYTE_LIMIT) {
      await reader.cancel().catch(() => undefined);
      throw new ToolInputError('The image is larger than 3 MiB. Compress or resize it.');
    }
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function decodeImageBase64(value: unknown): Uint8Array {
  if (typeof value !== 'string' || value.length === 0) throw new ToolInputError('imageBase64 must be a nonempty base64 string');
  if (value.length > PROJECT_IMAGE_BASE64_LIMIT) throw new ToolInputError('The image is larger than 3 MiB. Compress or resize it.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) throw new ToolInputError('imageBase64 is not valid base64 (send the bytes only, without a data: prefix)');
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function selection(image: ProjectMedia): ProjectMediaSelection {
  return { id: image.id, altText: image.altText, caption: image.caption, isReference: image.isReference };
}

function imageView(image: ProjectMedia) {
  return { id: image.id, position: image.position, altText: image.altText, caption: image.caption, contentType: image.contentType, url: `/api/v1/project-media/${encodeURIComponent(image.id)}` };
}

function success(value: object): McpToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value as JsonObject,
    isError: false,
  };
}

function failure(message: string, code: string, recovery: string, hint: { argument?: string; nextTool?: string } = {}): McpToolResult {
  return { content: [{ type: 'text', text: message }], structuredContent: { error: { code, message, recovery, ...hint } }, isError: true };
}

/** The argument at fault and the tool that supplies a valid value, when the server named them. */
export function domainErrorHint(details: Record<string, unknown>): { argument?: string; nextTool?: string } {
  const argument = typeof details.argument === 'string' ? details.argument : undefined;
  const nextTool = typeof details.nextTool === 'string' && byName.has(details.nextTool) ? details.nextTool : undefined;
  return { ...(argument ? { argument } : {}), ...(argument && nextTool ? { nextTool } : {}) };
}

function hintText(hint: { argument?: string; nextTool?: string }): string {
  if (!hint.argument) return '';
  return hint.nextTool ? ` Argument: ${hint.argument}; ${hint.nextTool} gives a valid value.` : ` Argument: ${hint.argument}.`;
}

export async function callTandunaMcpTool(
  name: string,
  argumentsValue: unknown,
  context: ToolContext,
): Promise<McpToolResult | null> {
  const tool = byName.get(name);
  if (!tool) return null;
  let mutationReturned = false;
  try {
    const result = await tool.run(context, argumentsValue);
    mutationReturned = tool.mutates;
    if (tool.mutates) await context.saveApp(context.app);
    return success(result);
  } catch (error) {
    if (!mutationReturned && error instanceof ToolInputError) return failure(error.message, 'INVALID_INPUT', 'Correct the named argument using this tool inputSchema before retrying.');
    if (!mutationReturned && isDomainError(error)) {
      const message = error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN'
        ? 'The requested project or item is unavailable to this Tanduna user.'
        : error.message;
      // Hidden or missing items get no hint: which lookup failed would tell a private project from a missing one.
      const hint = error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN' ? {} : domainErrorHint(error.details);
      const recovery = hint.argument
        ? `Fix ${hint.argument}${hint.nextTool ? ` with a value from ${hint.nextTool}` : ''}, then retry.${error.code === 'CONFLICT' ? ' Compare the saved record with your intended changes first.' : ''}`
        : error.code === 'CONFLICT' ? 'Read the current saved record and compare it with your intended changes. Do not replace its revision or creation key blindly.' : 'Check the tool arguments and your current project access. Read current state before another mutation.';
      return failure(`${error.code}: ${message}${hintText(hint)}`, error.code, recovery, hint);
    }
    return failure(tool.mutates ? 'The result could not be confirmed. This operation may already have been saved. Read current state before retrying; keep the same nonce or requestKey when the tool supports one.' : 'Tanduna could not complete this read. Retry the same read when the service is available.', tool.mutates ? 'OUTCOME_UNKNOWN' : 'UNAVAILABLE', tool.mutates ? 'Read saved state first. Never generate a replacement nonce/requestKey to retry the same operation. For a tool without a replay key, verify whether the record already exists before creating another.' : 'Retry the same read; no mutation was requested.');
  }
}
