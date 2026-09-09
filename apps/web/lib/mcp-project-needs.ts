import {
  PROJECT_NEED_KINDS, PROJECT_NEED_STATUSES, needId, needObject, needText,
  parseProjectNeedsQuery, parsePublishProjectNeed, parseUpdateProjectNeed, parseSetProjectNeedStatus,
  type ProjectNeedsQuery, type PublicProjectNeedsQuery,
} from '@multiplayer/server';
import type { RegisteredTool } from './mcp-tools';

const string = (description: string, maxLength = 200) => ({ type: 'string', minLength: 1, maxLength, description });
const object = (properties: object, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const slug = string('Project slug from projects.search or projects.get.');
const id = string('Exact saved need ID.');
const key = { ...string('Stable creation identity. Reuse this exact key and content after an unknown response.'), minLength: 8, pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]*$' };
const revision = { type: 'integer', minimum: 1, description: 'Exact revision from needs.get. Read and compare on conflict; never guess a newer revision.' };
const filters = { kind: { type: 'string', enum: PROJECT_NEED_KINDS }, skill: string('Exact skill label, ignoring ASCII case and edge whitespace.', 60), limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 }, after: string('Opaque nextCursor from the same query. Preserve filters while paging.', 600) };
const content = object({
  kind: { type: 'string', enum: PROJECT_NEED_KINDS },
  summary: string('Concrete help wanted; saved exactly as authored.', 500),
  skills: { type: 'array', maxItems: 12, items: string('Skill label.', 60) },
  destination: { oneOf: [object({ kind: { const: 'PROJECT' } }, ['kind']), object({ kind: { type: 'string', enum: ['TASK', 'PROPOSAL', 'CHANNEL'] }, id: string('An existing destination ID in this same project.') }, ['kind', 'id'])] },
}, ['kind', 'summary', 'skills', 'destination']);
const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
function projectSlug(value: unknown) {
  const parsed = needText(value, 200);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(parsed)) needId(undefined);
  return parsed;
}
function definition(name: string, title: string, description: string, inputSchema: Record<string, unknown>, mutates = false) {
  return { name: `tanduna.needs.${name}`, title, description, inputSchema, annotations: mutates ? write : read };
}
export const projectNeedsMcpTools: RegisteredTool[] = [
  {
    definition: definition('list_public', 'Find public contribution needs', 'Find open needs in public published projects with currently readable destinations. Defaults to 25, maximum 100. Kind and skill apply to the same need. Follow nextCursor using after and unchanged filters. Private and unlisted needs never appear, even for their owner.', object(filters)),
    mutates: false,
    async run({ app }, value) {
      const query = needObject(value ?? {}, Object.keys(filters), []);
      parseProjectNeedsQuery(query, true);
      return app.listPublicProjectNeeds(query as PublicProjectNeedsQuery);
    },
  },
  {
    definition: definition('list', 'Read project needs and history', 'Read needs in one accessible project. Defaults to OPEN; use ALL for retained filled/closed history. This does not grant editing authority. Follow nextCursor using after and unchanged filters.', object({ projectSlug: slug, status: { type: 'string', enum: [...PROJECT_NEED_STATUSES, 'ALL'], default: 'OPEN' }, ...filters }, ['projectSlug'])),
    mutates: false,
    async run({ app, actorId }, value) {
      const { projectSlug: rawSlug, ...query } = needObject(value, ['projectSlug', 'status', ...Object.keys(filters)], ['projectSlug']);
      parseProjectNeedsQuery(query);
      return app.listProjectNeeds(projectSlug(rawSlug), actorId, query as ProjectNeedsQuery);
    },
  },
  {
    definition: definition('get', 'Read an exact saved need', 'Read an exact need and its current revision, including records outside the first page. Use destinationUrl only when destinationAvailable is true. Read before updating or changing status.', object({ projectSlug: slug, needId: id }, ['projectSlug', 'needId'])),
    mutates: false,
    async run({ app, actorId }, value) {
      const input = needObject(value, ['projectSlug', 'needId']);
      return { need: await app.getProjectNeed(projectSlug(input.projectSlug), needId(input.needId), actorId) };
    },
  },
  {
    definition: definition('find_created', 'Check a needs creation without writing', 'After a lost publish response, look up your original requestKey in the same project. Returns the saved need or null, never creates one. A missing result is not permission to change the original key and blindly create a duplicate.', object({ projectSlug: slug, requestKey: key }, ['projectSlug', 'requestKey'])),
    mutates: false,
    async run({ app, actorId }, value) {
      const input = needObject(value, ['projectSlug', 'requestKey']);
      return { need: await app.findCreatedProjectNeed(actorId, projectSlug(input.projectSlug), needId(input.requestKey)) };
    },
  },
  {
    definition: definition('publish', 'Publish a contributor need', 'Publish with project.configure authority and a stable requestKey. Obtain user agreement first. Use typed same-project destination IDs, never external URLs. Retry an unknown result with the identical key/content or call find_created; never rotate the key for the same intended creation.', object({ projectSlug: slug, requestKey: key, content }, ['projectSlug', 'requestKey', 'content']), true),
    mutates: true,
    async run({ app, actorId }, value) {
      const { projectSlug: rawSlug, ...input } = needObject(value, ['projectSlug', 'requestKey', 'content']);
      return app.publishProjectNeed(actorId, projectSlug(rawSlug), parsePublishProjectNeed(input));
    },
  },
  {
    definition: definition('update', 'Update a saved contributor need', 'Replace content at the exact expectedRevision with project.configure authority and user agreement. A stale revision conflicts; read needs.get and compare before making a new decision. Retrying identical content at the original revision is supported.', object({ projectSlug: slug, needId: id, expectedRevision: revision, content }, ['projectSlug', 'needId', 'expectedRevision', 'content']), true),
    mutates: true,
    async run({ app, actorId }, value) {
      const { projectSlug: rawSlug, needId: rawId, ...input } = needObject(value, ['projectSlug', 'needId', 'expectedRevision', 'content']);
      return { need: await app.updateProjectNeed(actorId, projectSlug(rawSlug), needId(rawId), parseUpdateProjectNeed(input)) };
    },
  },
  {
    definition: definition('set_status', 'Fill, close or reopen a need', 'Change status at the exact expectedRevision with project.configure authority and user agreement. FILLED/CLOSED retain history and remove the need from public open filters. Reopening requires a currently valid destination. Identical retries preserve the original revision precondition.', object({ projectSlug: slug, needId: id, expectedRevision: revision, status: { type: 'string', enum: PROJECT_NEED_STATUSES } }, ['projectSlug', 'needId', 'expectedRevision', 'status']), true),
    mutates: true,
    async run({ app, actorId }, value) {
      const { projectSlug: rawSlug, needId: rawId, ...input } = needObject(value, ['projectSlug', 'needId', 'expectedRevision', 'status']);
      return { need: await app.setProjectNeedStatus(actorId, projectSlug(rawSlug), needId(rawId), parseSetProjectNeedStatus(input)) };
    },
  },
];
