import { DomainError } from '@multiplayer/domain';

export const PROJECT_NEED_KINDS = [
  'DEVELOPMENT',
  'DESIGN',
  'DOCUMENTATION',
  'TESTING',
  'OTHER',
] as const;
export const PROJECT_NEED_STATUSES = ['OPEN', 'FILLED', 'CLOSED'] as const;
export type ProjectNeedKind = (typeof PROJECT_NEED_KINDS)[number];
export type ProjectNeedStatus = (typeof PROJECT_NEED_STATUSES)[number];
export type ProjectNeedDestination =
  { kind: 'PROJECT' } | { kind: 'TASK' | 'PROPOSAL' | 'CHANNEL'; id: string };
export interface ProjectNeedContent {
  kind: ProjectNeedKind;
  summary: string;
  skills: string[];
  destination: ProjectNeedDestination;
}
export interface ProjectNeed {
  id: string;
  projectId: string;
  content: ProjectNeedContent;
  status: ProjectNeedStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}
/** Internal persistence only; these creation-recovery fields never enter public DTOs. */
export interface ProjectNeedRecord extends ProjectNeed {
  creatorActorId: string;
  requestKey: string;
  creationContent: ProjectNeedContent;
}
export interface ProjectNeedView extends ProjectNeed {
  destinationUrl: string | null;
  destinationAvailable: boolean;
}
export interface PublicProjectNeedView extends ProjectNeedView {
  projectSlug: string;
  projectName: string;
}
export interface ProjectNeedsQuery {
  status?: ProjectNeedStatus | 'ALL';
  kind?: ProjectNeedKind;
  skill?: string;
  limit?: number;
  after?: string;
}
export interface PublicProjectNeedsQuery {
  projectIds?: string[];
  kind?: ProjectNeedKind;
  skill?: string;
  limit?: number;
  after?: string;
}
export interface NeedPage<T> {
  items: T[];
  nextCursor: string | null;
}
export interface PublishProjectNeedInput {
  requestKey: string;
  content: ProjectNeedContent;
}
export interface UpdateProjectNeedInput {
  expectedRevision: number;
  content: ProjectNeedContent;
}
export interface SetProjectNeedStatusInput {
  expectedRevision: number;
  status: ProjectNeedStatus;
}

export function invalidNeed(message = 'Invalid project need'): never {
  throw new DomainError('INVALID_INPUT', message);
}
export function needObject(
  value: unknown,
  keys: readonly string[],
  required: readonly string[] = keys,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalidNeed();
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).some((key) => !keys.includes(key)) ||
    required.some((key) => !Object.hasOwn(row, key))
  )
    return invalidNeed();
  return row;
}
export function needText(value: unknown, max: number): string {
  if (
    typeof value !== 'string' ||
    value.includes('\0') ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value) ||
    Array.from(value).length > max
  )
    return invalidNeed();
  return value;
}
/** ASCII whitespace edges and ASCII case folding; Unicode labels are otherwise exact. */
export function projectNeedSkillKey(label: string): string {
  return label
    .replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, '')
    .replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}
export function needId(value: unknown): string {
  const id = needText(value, 200);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id))
    return invalidNeed('Invalid destination or need ID');
  return id;
}
export function parseProjectNeedContent(value: unknown): ProjectNeedContent {
  const row = needObject(value, ['kind', 'summary', 'skills', 'destination']);
  if (!PROJECT_NEED_KINDS.includes(row.kind as ProjectNeedKind))
    return invalidNeed('Invalid need kind');
  const summary = needText(row.summary, 500);
  if (!summary.trim()) return invalidNeed('A need summary is required');
  if (!Array.isArray(row.skills) || row.skills.length > 12)
    return invalidNeed('Use at most 12 skills');
  const skills: string[] = [];
  const keys = new Set<string>();
  for (const value of row.skills) {
    const label = needText(value, 60);
    const key = projectNeedSkillKey(label);
    if (!key || !label.trim()) return invalidNeed('A skill label is required');
    if (!keys.has(key)) {
      skills.push(label);
      keys.add(key);
    }
  }
  const target = needObject(row.destination, ['kind', 'id'], ['kind']);
  let destination: ProjectNeedDestination;
  if (target.kind === 'PROJECT') {
    if (Object.hasOwn(target, 'id')) return invalidNeed('A project destination has no target ID');
    destination = { kind: 'PROJECT' };
  } else {
    if (!['TASK', 'PROPOSAL', 'CHANNEL'].includes(String(target.kind)))
      return invalidNeed('Invalid destination');
    destination = { kind: target.kind as 'TASK' | 'PROPOSAL' | 'CHANNEL', id: needId(target.id) };
  }
  return { kind: row.kind as ProjectNeedKind, summary, skills, destination };
}
function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) >= 2147483647)
    return invalidNeed('Invalid expected revision');
  return Number(value);
}
export function parsePublishProjectNeed(value: unknown): PublishProjectNeedInput {
  const row = needObject(value, ['requestKey', 'content']);
  const requestKey = needId(row.requestKey);
  if (requestKey.length < 8) return invalidNeed('Request key must contain 8–200 characters');
  return { requestKey, content: parseProjectNeedContent(row.content) };
}
export function parseUpdateProjectNeed(value: unknown): UpdateProjectNeedInput {
  const row = needObject(value, ['expectedRevision', 'content']);
  return {
    expectedRevision: revision(row.expectedRevision),
    content: parseProjectNeedContent(row.content),
  };
}
export function parseSetProjectNeedStatus(value: unknown): SetProjectNeedStatusInput {
  const row = needObject(value, ['expectedRevision', 'status']);
  if (!PROJECT_NEED_STATUSES.includes(row.status as ProjectNeedStatus))
    return invalidNeed('Invalid need status');
  return {
    expectedRevision: revision(row.expectedRevision),
    status: row.status as ProjectNeedStatus,
  };
}
export interface ParsedNeedsQuery {
  status: ProjectNeedStatus | 'ALL';
  kind: ProjectNeedKind | null;
  skill: string | null;
  limit: number;
  after: { createdAt: number; id: string } | null;
  projectIds: string[] | null;
}
export function parseProjectNeedsQuery(value: unknown = {}, publicly = false): ParsedNeedsQuery {
  const row = needObject(
    value,
    ['kind', 'skill', 'limit', 'after', ...(publicly ? ['projectIds'] : ['status'])],
    [],
  );
  const status = publicly ? 'OPEN' : row.status === undefined ? 'OPEN' : row.status;
  if (status !== 'ALL' && !PROJECT_NEED_STATUSES.includes(status as ProjectNeedStatus))
    return invalidNeed('Invalid need status filter');
  if (row.kind !== undefined && !PROJECT_NEED_KINDS.includes(row.kind as ProjectNeedKind))
    return invalidNeed('Invalid need kind filter');
  let skill: string | null = null;
  if (row.skill !== undefined) {
    skill = projectNeedSkillKey(needText(row.skill, 60));
    if (!skill || !String(row.skill).trim()) return invalidNeed('Invalid skill filter');
  }
  const limit = row.limit === undefined ? 25 : row.limit;
  if (!Number.isInteger(limit) || Number(limit) < 1 || Number(limit) > 100)
    return invalidNeed('Page size must be 1–100');
  let after: ParsedNeedsQuery['after'] = null;
  if (row.after !== undefined) {
    const cursor = needText(row.after, 600);
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return invalidNeed('Invalid cursor');
    try {
      const tuple: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      if (
        !Array.isArray(tuple) ||
        tuple.length !== 2 ||
        !Number.isSafeInteger(tuple[0]) ||
        tuple[0] < 0
      )
        return invalidNeed('Invalid cursor');
      after = { createdAt: tuple[0] as number, id: needId(tuple[1]) };
    } catch {
      return invalidNeed('Invalid cursor');
    }
  }
  let projectIds: string[] | null = null;
  if (row.projectIds !== undefined) {
    if (!Array.isArray(row.projectIds) || row.projectIds.length > 100)
      return invalidNeed('Use at most 100 project IDs');
    projectIds = [...new Set(row.projectIds.map(needId))];
  }
  return {
    status: status as ProjectNeedStatus | 'ALL',
    kind: (row.kind as ProjectNeedKind) ?? null,
    skill,
    limit: Number(limit),
    after,
    projectIds,
  };
}
export function projectNeedUrl(slug: string, target: ProjectNeedDestination): string {
  const project = encodeURIComponent(slug);
  if (target.kind === 'PROJECT') return `/projects/${project}`;
  const section = { TASK: 'tasks', PROPOSAL: 'proposals', CHANNEL: 'channels' }[target.kind];
  return `/p/${project}/${section}/${encodeURIComponent(target.id)}`;
}
export function sameNeedContent(a: ProjectNeedContent, b: ProjectNeedContent): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
export function needPublicFields(row: ProjectNeed): ProjectNeed {
  return {
    id: row.id,
    projectId: row.projectId,
    content: structuredClone(row.content),
    status: row.status,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
export function needPage<T extends ProjectNeed>(rows: T[], limit: number): NeedPage<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString('base64url')
        : null,
  };
}

export interface PublicProjectNeedSummariesQuery {
  projectIds: string[];
  kind?: ProjectNeedKind;
  skill?: string;
}
export interface PublicProjectNeedSummary {
  projectId: string;
  projectSlug: string;
  projectName: string;
  openNeedCount: number;
  sample: ProjectNeedView[];
}
export function parsePublicProjectNeedSummariesQuery(value: unknown): ParsedNeedsQuery {
  const row = needObject(value, ['projectIds', 'kind', 'skill'], ['projectIds']);
  return parseProjectNeedsQuery(row, true);
}
