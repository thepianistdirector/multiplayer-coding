import type { MultiplayerApp } from './app.js';
import type { TaskPublication } from './task-publication-types.js';
import { publicationHasProviderPass, publicationStore } from './task-publications.js';

export interface PublishedTaskPlanRequest { limit?: number; cursor?: string }
export interface PublishedTaskPlanPage { plans: TaskPublication[]; nextCursor: string | null; reset: boolean }
export interface PublishedPlanCursor { publishedAt: number; id: string }
export function planPageLimit(input: PublishedTaskPlanRequest): number {
  return Number.isInteger(input.limit) ? Math.max(1, Math.min(25, input.limit!)) : 10;
}
export function decodePlanCursor(projectId: string, limit: number, raw?: string): PublishedPlanCursor | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (value.v !== 1 || value.projectId !== projectId || value.limit !== limit || !Number.isSafeInteger(value.publishedAt) || typeof value.id !== 'string' || !value.id || value.id.length > 160) return null;
    return { publishedAt: value.publishedAt, id: value.id };
  } catch { return null; }
}
export function comparePublishedPlan(a: PublishedPlanCursor, b: PublishedPlanCursor): number {
  return b.publishedAt - a.publishedAt || Buffer.compare(Buffer.from(b.id), Buffer.from(a.id));
}
export function publishedPlanPage(projectId: string, limit: number, selected: TaskPublication[], reset: boolean): PublishedTaskPlanPage {
  const plans = selected.slice(0, limit);
  const last = plans.at(-1);
  const nextCursor = selected.length > limit && last ? Buffer.from(JSON.stringify({ v: 1, projectId, limit, publishedAt: last.publishedAt, id: last.id })).toString('base64url') : null;
  return { plans, nextCursor, reset };
}
export async function listPublishedTaskPlans(app: MultiplayerApp, slug: string, viewerId: string | null, input: PublishedTaskPlanRequest = {}): Promise<PublishedTaskPlanPage> {
  const project = await app.getProjectBySlug(slug, viewerId);
  const limit = planPageLimit(input);
  const cursor = decodePlanCursor(project.id, limit, input.cursor);
  const selected = publicationStore(app.db).taskPublications
    .filter((plan) => plan.projectId === project.id && plan.status === 'PUBLISHED' && plan.publishedAt !== null && publicationHasProviderPass(plan))
    .filter((plan) => !cursor || comparePublishedPlan({ id: plan.id, publishedAt: plan.publishedAt! }, cursor) > 0)
    .sort((a, b) => comparePublishedPlan({ id: a.id, publishedAt: a.publishedAt! }, { id: b.id, publishedAt: b.publishedAt! }))
    .slice(0, limit + 1);
  return publishedPlanPage(project.id, limit, structuredClone(selected), Boolean(input.cursor && !cursor));
}
