import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Project } from './models.js';
import { now } from './ids.js';

/**
 * A project's long-term roadmap for people: where it is going (vision), what it wants to reach at
 * each horizon (for example 5 years, 3 years, 12 months) and what each quarter is for. The next
 * waves of concrete quests come from published task plans, not from this record.
 */
export interface ProjectRoadmapHorizon {
  label: string;
  summary: string;
  goals: string[];
}

export const PROJECT_ROADMAP_QUARTER_STATUSES = ['done', 'now', 'next', 'later'] as const;
export type ProjectRoadmapQuarterStatus = (typeof PROJECT_ROADMAP_QUARTER_STATUSES)[number];

export interface ProjectRoadmapQuarter {
  label: string;
  status: ProjectRoadmapQuarterStatus;
  theme: string;
  summary: string;
  goals: string[];
}

export interface ProjectRoadmap {
  vision: string;
  horizons: ProjectRoadmapHorizon[];
  quarters: ProjectRoadmapQuarter[];
}

/** The saved roadmap, or null when the project has none. `updatedAt` is the concurrency token. */
export interface ProjectRoadmapView {
  roadmap: ProjectRoadmap | null;
  updatedAt: number | null;
}

export interface UpdateProjectRoadmapInput {
  /** `updatedAt` from the latest read, or null when no roadmap was saved. */
  expectedUpdatedAt: number | null;
  /** The complete replacement, or null to remove the roadmap. */
  roadmap: ProjectRoadmap | null;
}

export interface ProjectRoadmapRecord {
  projectId: string;
  roadmap: ProjectRoadmap;
  updatedBy: string | null;
  updatedAt: number;
}

export const PROJECT_ROADMAP_LIMITS = {
  vision: 1200,
  horizons: 4,
  quarters: 8,
  label: 60,
  theme: 120,
  summary: 800,
  goals: 8,
  goal: 240,
} as const;

function invalid(message: string): never {
  throw new DomainError('INVALID_INPUT', message);
}

function object(value: unknown, name: string, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${name} must be an object`);
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) if (!keys.includes(key)) invalid(`${name}.${key} is not a roadmap field`);
  return record;
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Text with visible content and at most `max` characters, counted in code points. */
function text(value: unknown, name: string, max: number, required = true): string {
  if (typeof value !== 'string') invalid(`${name} must be a string`);
  // PostgreSQL jsonb cannot store NUL or an unpaired surrogate; refuse them on both backends.
  if (value.includes('\u0000') || LONE_SURROGATE.test(value)) invalid(`${name} contains characters that cannot be stored`);
  if (required && !/\S/u.test(value)) invalid(`${name} must not be blank`);
  if ([...value].length > max) invalid(`${name} must be at most ${max} characters`);
  return value;
}

function list<T>(value: unknown, name: string, max: number, item: (entry: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) invalid(`${name} must be an array`);
  if (value.length > max) invalid(`${name} has at most ${max} entries`);
  return value.map((entry, index) => item(entry, `${name}[${index}]`));
}

function goals(value: unknown, name: string): string[] {
  return list(value, name, PROJECT_ROADMAP_LIMITS.goals, (entry, path) => text(entry, path, PROJECT_ROADMAP_LIMITS.goal));
}

/** Strict parse of a complete roadmap: exact keys, bounded text, no defaults. */
export function parseProjectRoadmap(value: unknown): ProjectRoadmap {
  const input = object(value, 'roadmap', ['vision', 'horizons', 'quarters']);
  return {
    vision: text(input.vision, 'roadmap.vision', PROJECT_ROADMAP_LIMITS.vision),
    horizons: list(input.horizons, 'roadmap.horizons', PROJECT_ROADMAP_LIMITS.horizons, (entry, path) => {
      const horizon = object(entry, path, ['label', 'summary', 'goals']);
      return {
        label: text(horizon.label, `${path}.label`, PROJECT_ROADMAP_LIMITS.label),
        summary: text(horizon.summary, `${path}.summary`, PROJECT_ROADMAP_LIMITS.summary),
        goals: goals(horizon.goals, `${path}.goals`),
      };
    }),
    quarters: list(input.quarters, 'roadmap.quarters', PROJECT_ROADMAP_LIMITS.quarters, (entry, path) => {
      const quarter = object(entry, path, ['label', 'status', 'theme', 'summary', 'goals']);
      if (!PROJECT_ROADMAP_QUARTER_STATUSES.includes(quarter.status as ProjectRoadmapQuarterStatus)) {
        invalid(`${path}.status must be one of ${PROJECT_ROADMAP_QUARTER_STATUSES.join(', ')}`);
      }
      return {
        label: text(quarter.label, `${path}.label`, PROJECT_ROADMAP_LIMITS.label),
        status: quarter.status as ProjectRoadmapQuarterStatus,
        theme: text(quarter.theme, `${path}.theme`, PROJECT_ROADMAP_LIMITS.theme),
        summary: text(quarter.summary, `${path}.summary`, PROJECT_ROADMAP_LIMITS.summary, false),
        goals: goals(quarter.goals, `${path}.goals`),
      };
    }),
  };
}

export function parseUpdateProjectRoadmapInput(value: unknown): UpdateProjectRoadmapInput {
  const input = object(value, 'input', ['expectedUpdatedAt', 'roadmap']);
  const expected = input.expectedUpdatedAt;
  if (expected !== null && !(typeof expected === 'number' && Number.isSafeInteger(expected) && expected > 0)) {
    invalid('expectedUpdatedAt must be null or the updatedAt from the latest read');
  }
  return { expectedUpdatedAt: expected as number | null, roadmap: input.roadmap === null ? null : parseProjectRoadmap(input.roadmap) };
}

/** Read a stored roadmap defensively; a malformed stored value reads as no roadmap. */
export function storedProjectRoadmap(value: unknown): ProjectRoadmap | null {
  try {
    return parseProjectRoadmap(value);
  } catch {
    return null;
  }
}

/** Match project_roadmaps SELECT (can_read_project_content), narrower than project-row visibility. */
function canReadContent(app: MultiplayerApp, project: Project, viewerId: string | null): boolean {
  return (
    (project.visibility === 'PUBLIC' && project.status !== 'DRAFT') ||
    app.db.projectMembers.some((member) => member.projectId === project.id && member.userId === viewerId)
  );
}

export async function getProjectRoadmap(app: MultiplayerApp, slug: string, viewerId: string | null): Promise<ProjectRoadmapView> {
  const project = await app.getProjectBySlug(slug, viewerId);
  if (!canReadContent(app, project, viewerId)) return { roadmap: null, updatedAt: null };
  const row = app.db.projectRoadmaps.find((item) => item.projectId === project.id);
  // A stored value the parser refuses reads as no roadmap but keeps its token, as in Postgres.
  return row ? { roadmap: storedProjectRoadmap(row.roadmap), updatedAt: row.updatedAt } : { roadmap: null, updatedAt: null };
}

export async function updateProjectRoadmap(
  app: MultiplayerApp,
  actorId: string,
  slug: string,
  input: UpdateProjectRoadmapInput,
): Promise<ProjectRoadmapView> {
  const { expectedUpdatedAt, roadmap } = parseUpdateProjectRoadmapInput(input);
  const project = await app.getProjectBySlug(slug, actorId);
  // Content visibility first: a pending invitee sees the project row but not its roadmap.
  if (!canReadContent(app, project, actorId)) throw new DomainError('NOT_FOUND', 'Project not found');
  await app.requireCap(actorId, project, 'project.configure');
  const index = app.db.projectRoadmaps.findIndex((item) => item.projectId === project.id);
  const current = index === -1 ? null : app.db.projectRoadmaps[index]!;
  if ((current?.updatedAt ?? null) !== expectedUpdatedAt) {
    throw new DomainError('CONFLICT', 'The roadmap changed. Read it again before saving.');
  }
  if (roadmap === null) {
    if (index !== -1) app.db.projectRoadmaps.splice(index, 1);
    return { roadmap: null, updatedAt: null };
  }
  const updatedAt = Math.max(now(), (current?.updatedAt ?? 0) + 1);
  const record: ProjectRoadmapRecord = { projectId: project.id, roadmap: structuredClone(roadmap), updatedBy: actorId, updatedAt };
  if (index === -1) app.db.projectRoadmaps.push(record);
  else app.db.projectRoadmaps[index] = record;
  return { roadmap: structuredClone(roadmap), updatedAt };
}
