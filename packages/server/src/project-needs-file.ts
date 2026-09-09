import {
  assertCapability,
  capabilitiesForOrgRole,
  capabilitiesForProjectRole,
  DomainError,
  unionCapabilities,
} from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Project } from './models.js';
import { createId, now } from './ids.js';
import {
  publicationEntry,
  publicationForProposal,
  publicationHasProviderPass,
} from './task-publications.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';
import {
  parsePublicProjectNeedSummariesQuery,
  needId,
  needPage,
  needPublicFields,
  parseProjectNeedsQuery,
  parsePublishProjectNeed,
  parseSetProjectNeedStatus,
  parseUpdateProjectNeed,
  projectNeedSkillKey,
  projectNeedUrl,
  sameNeedContent,
  type ParsedNeedsQuery,
  type ProjectNeedContent,
  type ProjectNeedDestination,
  type ProjectNeedRecord,
  type ProjectNeedsQuery,
  type ProjectNeedView,
  type PublicProjectNeedsQuery,
  type PublicProjectNeedView,
  type PublishProjectNeedInput,
  type SetProjectNeedStatusInput,
  type UpdateProjectNeedInput,
} from './project-needs.js';

function caps(app: MultiplayerApp, project: Project, actor: string | null) {
  const member = app.db.projectMembers.find(
    (row) => row.projectId === project.id && row.userId === actor,
  );
  const org = app.db.organizationMembers.find(
    (row) => row.organizationId === project.organizationId && row.userId === actor,
  );
  return unionCapabilities(
    member ? capabilitiesForProjectRole(member.role) : new Set(),
    org ? capabilitiesForOrgRole(org.role) : new Set(),
  );
}
function contentReadable(app: MultiplayerApp, project: Project, actor: string | null): boolean {
  return (
    (project.visibility === 'PUBLIC' && project.status !== 'DRAFT') ||
    (actor !== null &&
      app.db.projectMembers.some((row) => row.projectId === project.id && row.userId === actor))
  );
}
function currentProject(app: MultiplayerApp, id: string, slug: string): Project {
  const project = app.db.projects.find((row) => row.id === id && row.slug === slug);
  if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
  return project;
}
function requireEditor(app: MultiplayerApp, project: Project, actor: string): void {
  assertCapability(caps(app, project, actor), 'project.configure');
  if (!contentReadable(app, project, actor))
    throw new DomainError('NOT_FOUND', 'Project not found');
}
function destinationReadable(
  app: MultiplayerApp,
  project: Project,
  target: ProjectNeedDestination,
  viewer: string | null,
): boolean {
  if (!contentReadable(app, project, viewer)) return false;
  if (target.kind === 'PROJECT') return true;
  if (target.kind === 'CHANNEL')
    return app.db.channels.some((row) => row.projectId === project.id && row.id === target.id);
  const planningEditor = caps(app, project, viewer).has('task.create');
  if (target.kind === 'TASK') {
    const task = app.db.tasks.find((row) => row.projectId === project.id && row.id === target.id);
    return (
      !!task &&
      (planningEditor ||
        ['LEGACY_UNREVIEWED', 'PUBLISHED'].includes(publicationEntry(app.db, task).state))
    );
  }
  const proposal = app.db.proposals.find(
    (row) => row.projectId === project.id && row.id === target.id,
  );
  if (!proposal) return false;
  const publication = publicationForProposal(app.db, proposal.id);
  return planningEditor || !publication || publicationHasProviderPass(publication);
}
function validateDestination(
  app: MultiplayerApp,
  project: Project,
  content: ProjectNeedContent,
  actor: string,
  open: boolean,
): void {
  const viewer = open && project.visibility === 'PUBLIC' ? null : actor;
  if (!destinationReadable(app, project, content.destination, viewer))
    throw new DomainError('NOT_FOUND', 'Need destination is unavailable');
}
function view(
  app: MultiplayerApp,
  project: Project,
  row: ProjectNeedRecord,
  viewer: string | null,
): ProjectNeedView {
  const available = destinationReadable(app, project, row.content.destination, viewer);
  return {
    ...needPublicFields(row),
    destinationAvailable: available,
    destinationUrl: available ? projectNeedUrl(project.slug, row.content.destination) : null,
  };
}
async function editorScope(app: MultiplayerApp, actor: string, slug: string): Promise<Project> {
  const project = await app.getProjectBySlug(slug, actor);
  await app.requireCap(actor, project, 'project.configure');
  const current = currentProject(app, project.id, slug);
  requireEditor(app, current, actor);
  return current;
}
async function persist(
  app: MultiplayerApp,
  next: ProjectNeedRecord,
  validate: () => void,
): Promise<void> {
  // This is a single-process file fixture. Reject any observed database change
  // during I/O, including unrelated fields, rather than writing a stale snapshot.
  const expectedDatabase = JSON.stringify(app.db);
  const staged = structuredClone(app.db);
  const index = staged.projectNeeds.findIndex((row) => row.id === next.id);
  if (index < 0) staged.projectNeeds.push(next);
  else staged.projectNeeds[index] = next;
  await taskPublicationPersistence(app)(
    staged,
    () => {
      app.db.projectNeeds = staged.projectNeeds;
    },
    () => {
      validate();
      if (JSON.stringify(app.db) !== expectedDatabase)
        throw new DomainError('CONFLICT', 'Local state changed. Reload before saving.');
    },
  );
}
export async function publishProjectNeed(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  input: PublishProjectNeedInput,
) {
  const parsed = parsePublishProjectNeed(input);
  return withTaskPublicationWrite(app, async () => {
    const project = await editorScope(app, actor, slug);
    const existing = app.db.projectNeeds.find(
      (row) =>
        row.projectId === project.id &&
        row.creatorActorId === actor &&
        row.requestKey === parsed.requestKey,
    );
    if (existing) {
      if (!sameNeedContent(existing.creationContent, parsed.content))
        throw new DomainError('CONFLICT', 'Request key already used for another need');
      return { need: view(app, project, existing, actor), created: false };
    }
    const validate = () => {
      const current = currentProject(app, project.id, slug);
      requireEditor(app, current, actor);
      validateDestination(app, current, parsed.content, actor, true);
    };
    validate();
    const at = now();
    const next: ProjectNeedRecord = {
      id: createId('need'),
      projectId: project.id,
      creatorActorId: actor,
      requestKey: parsed.requestKey,
      creationContent: structuredClone(parsed.content),
      content: parsed.content,
      status: 'OPEN',
      revision: 1,
      createdAt: at,
      updatedAt: at,
    };
    await persist(app, next, validate);
    return { need: view(app, currentProject(app, project.id, slug), next, actor), created: true };
  });
}
export async function updateProjectNeed(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  id: string,
  input: UpdateProjectNeedInput,
) {
  const parsed = parseUpdateProjectNeed(input);
  return change(app, actor, slug, needId(id), parsed.expectedRevision, { content: parsed.content });
}
export async function setProjectNeedStatus(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  id: string,
  input: SetProjectNeedStatusInput,
) {
  const parsed = parseSetProjectNeedStatus(input);
  return change(app, actor, slug, needId(id), parsed.expectedRevision, { status: parsed.status });
}
function change(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  id: string,
  expected: number,
  part: { content: ProjectNeedContent } | { status: ProjectNeedRecord['status'] },
) {
  return withTaskPublicationWrite(app, async () => {
    const project = await editorScope(app, actor, slug);
    const existing = app.db.projectNeeds.find(
      (row) => row.id === id && row.projectId === project.id,
    );
    if (!existing) throw new DomainError('NOT_FOUND', 'Project need not found');
    const equal =
      'content' in part
        ? sameNeedContent(existing.content, part.content)
        : existing.status === part.status;
    if (existing.revision !== expected) {
      if (existing.revision === expected + 1 && equal) return view(app, project, existing, actor);
      throw new DomainError('CONFLICT', 'Project need changed. Reload before saving.');
    }
    if (equal) return view(app, project, existing, actor);
    const next = structuredClone({
      ...existing,
      ...part,
      revision: existing.revision + 1,
      updatedAt: now(),
    });
    const validate = () => {
      const current = currentProject(app, project.id, slug);
      requireEditor(app, current, actor);
      const record = app.db.projectNeeds.find(
        (row) => row.id === id && row.projectId === project.id,
      );
      if (!record || record.revision !== expected)
        throw new DomainError('CONFLICT', 'Project need changed. Reload before saving.');
      // Closing/filling remains possible after a target disappears.
      if ('content' in part || next.status === 'OPEN')
        validateDestination(app, current, next.content, actor, next.status === 'OPEN');
    };
    validate();
    await persist(app, next, validate);
    return view(app, currentProject(app, project.id, slug), next, actor);
  });
}
function matches(row: ProjectNeedRecord, query: ParsedNeedsQuery): boolean {
  return (
    (query.status === 'ALL' || row.status === query.status) &&
    (!query.kind || row.content.kind === query.kind) &&
    (!query.skill ||
      row.content.skills.some((skill) => projectNeedSkillKey(skill) === query.skill)) &&
    (!query.projectIds || query.projectIds.includes(row.projectId)) &&
    (!query.after ||
      row.createdAt < query.after.createdAt ||
      (row.createdAt === query.after.createdAt && row.id < query.after.id))
  );
}
function ordered(rows: ProjectNeedRecord[]): ProjectNeedRecord[] {
  return rows.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}
export async function listProjectNeeds(
  app: MultiplayerApp,
  slug: string,
  viewer: string | null,
  input: ProjectNeedsQuery = {},
) {
  const query = parseProjectNeedsQuery(input);
  const observed = await app.getPublicProject(slug, viewer);
  const project = currentProject(app, observed.id, slug);
  if (!contentReadable(app, project, viewer))
    throw new DomainError('NOT_FOUND', 'Project not found');
  const editor = caps(app, project, viewer).has('project.configure');
  const rows = ordered(
    app.db.projectNeeds.filter((row) => row.projectId === project.id && matches(row, query)),
  )
    .map((row) => view(app, project, row, viewer))
    .filter((row) => row.destinationAvailable || (editor && query.status !== 'OPEN'));
  return needPage(rows, query.limit);
}
export async function listPublicProjectNeeds(
  app: MultiplayerApp,
  input: PublicProjectNeedsQuery = {},
) {
  const query = parseProjectNeedsQuery(input, true);
  const projects = new Map(
    app.db.projects
      .filter((row) => row.visibility === 'PUBLIC' && row.status !== 'DRAFT')
      .map((row) => [row.id, row]),
  );
  const rows: PublicProjectNeedView[] = [];
  for (const row of ordered(
    app.db.projectNeeds.filter((row) => projects.has(row.projectId) && matches(row, query)),
  )) {
    const project = projects.get(row.projectId)!;
    const projected = view(app, project, row, null);
    if (projected.destinationAvailable)
      rows.push({ ...projected, projectSlug: project.slug, projectName: project.name });
    if (rows.length > query.limit) break;
  }
  return needPage(rows, query.limit);
}

export async function getProjectNeed(
  app: MultiplayerApp,
  slug: string,
  id: string,
  viewer: string | null,
): Promise<ProjectNeedView> {
  needId(id);
  const observed = await app.getPublicProject(slug, viewer);
  const project = currentProject(app, observed.id, slug);
  if (!contentReadable(app, project, viewer))
    throw new DomainError('NOT_FOUND', 'Project need not found');
  const record = app.db.projectNeeds.find((row) => row.id === id && row.projectId === project.id);
  if (!record) throw new DomainError('NOT_FOUND', 'Project need not found');
  const result = view(app, project, record, viewer);
  if (!result.destinationAvailable && !caps(app, project, viewer).has('project.configure'))
    throw new DomainError('NOT_FOUND', 'Project need not found');
  return result;
}
export async function findCreatedProjectNeed(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  requestKey: string,
): Promise<ProjectNeedView | null> {
  needId(requestKey);
  if (requestKey.length < 8) throw new DomainError('INVALID_INPUT', 'Invalid request key');
  const project = await editorScope(app, actor, slug);
  const record = app.db.projectNeeds.find(
    (row) =>
      row.projectId === project.id && row.creatorActorId === actor && row.requestKey === requestKey,
  );
  return record ? view(app, project, record, actor) : null;
}

export async function getPublicProjectNeedSummaries(
  app: MultiplayerApp,
  input: import('./project-needs.js').PublicProjectNeedSummariesQuery,
): Promise<import('./project-needs.js').PublicProjectNeedSummary[]> {
  const query = parsePublicProjectNeedSummariesQuery(input);
  const result = new Map<string, import('./project-needs.js').PublicProjectNeedSummary>();
  for (const id of query.projectIds!) {
    const project = app.db.projects.find(
      (row) => row.id === id && row.visibility === 'PUBLIC' && row.status !== 'DRAFT',
    );
    if (project)
      result.set(id, {
        projectId: id,
        projectSlug: project.slug,
        projectName: project.name,
        openNeedCount: 0,
        sample: [],
      });
  }
  const projects = new Map(
    app.db.projects.filter((row) => result.has(row.id)).map((row) => [row.id, row]),
  );
  for (const row of ordered(
    app.db.projectNeeds.filter((row) => result.has(row.projectId) && matches(row, query)),
  )) {
    const projected = view(app, projects.get(row.projectId)!, row, null);
    if (!projected.destinationAvailable) continue;
    const summary = result.get(row.projectId)!;
    summary.openNeedCount += 1;
    if (summary.sample.length < 3) summary.sample.push(projected);
  }
  return [...result.values()];
}
