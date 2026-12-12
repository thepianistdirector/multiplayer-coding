import { DomainError } from '@multiplayer/domain';
import { loadVisibleProjectBySlug } from './authz.js';
import { withActor, type PgContext, type PoolClient } from './client.js';

export type QuestPlanCapability = { canPreview: boolean; canSave: boolean };
type Wave = {
  key: string;
  id: string;
  publicationId: string | null;
  name: string;
  position: number;
  startsOn: string | null;
  endsOn: string | null;
};
type Quest = {
  questId: string;
  title: string;
  status: string;
  revision: number;
  publicationId: string | null;
  roadmapPosition: number | null;
  waveKey: string | null;
  dependsOnQuestIds: string[];
  current: boolean;
  editable: boolean;
  available: boolean;
};
type Snapshot = {
  version: string;
  writesEnabled: boolean;
  quests: Record<string, Quest>;
  waves: Record<string, Wave>;
};
type Changes<T> = Record<string, { before: T | null; after: T | null }>;
export type QuestPlanPreview = {
  version: string;
  digest: string;
  changes: { waves: Changes<Wave>; quests: Changes<Quest> };
};
export type QuestPlanPage = {
  version: string;
  writesEnabled: boolean;
  waves: Wave[];
  quests: Quest[];
  totalQuests: number;
  nextOffset: number | null;
};
export type QuestPlanInput = { expectedVersion: string; edits: Record<string, unknown> };
export type QuestPlanRead = QuestPlanInput | { expectedVersion?: string; offset?: number; limit?: number };
export type QuestPlanSave = QuestPlanInput & { previewDigest: string };
export type SavedQuestPlan = QuestPlanPreview & { verified: true };

const reload = { argument: 'questPlan.expectedVersion', nextTool: 'tanduna.projects.get' };
function conflict(): never {
  throw new DomainError('CONFLICT', 'The quest plan, work or preview changed. Reload and preview the edits again.', reload);
}

async function withPlan<T>(
  ctx: PgContext,
  actorId: string,
  slug: string,
  operation: (tx: PoolClient, id: string) => Promise<T>,
): Promise<T> {
  try {
    return await withActor(ctx.pool, actorId, async (tx) => {
      const project = await loadVisibleProjectBySlug(tx, slug, actorId);
      return operation(tx, project.id);
    });
  } catch (error) {
    if (error instanceof DomainError && error.code === 'CONFLICT') conflict();
    const code = (error as { code?: string })?.code;
    if (code === '42501') throw new DomainError('FORBIDDEN', 'Project owner or admin required');
    if (code === '55000') throw new DomainError('INVALID_STATE', 'Plan saves are paused. Read or preview the plan first.');
    if (code === '22023' || code === '22P05' || code === '22021') {
      const cause = (error as Error).message;
      const safe = ['Quest prerequisites form a cycle', 'A protected quest occupies this wave', 'Quest is protected',
        'Only empty waves can be removed', 'Unknown quest or wave', 'List each wave key once', 'No changes',
        'Use ISO calendar dates', 'Wave ends before it starts', 'Use a new wave key', 'Give the wave a short name'];
      throw new DomainError('INVALID_INPUT', safe.includes(cause) ? cause : 'Invalid wave or quest changes', {
        argument: 'questPlan.edits', nextTool: 'tanduna.projects.get',
      });
    }
    throw error;
  }
}

export function getQuestPlanCapability(ctx: PgContext, actorId: string, slug: string) {
  return withPlan(ctx, actorId, slug, async (tx, id) =>
    (await tx.query<{ value: QuestPlanCapability }>('SELECT quest_plan_capability($1) AS value', [id])).rows[0]!.value);
}

async function snapshot(tx: PoolClient, id: string) {
  return (await tx.query<{ value: Snapshot }>('SELECT read_quest_plan($1) AS value', [id])).rows[0]!.value;
}

export function getQuestPlan(ctx: PgContext, actorId: string, slug: string, input: QuestPlanRead): Promise<QuestPlanPage | QuestPlanPreview> {
  return withPlan(ctx, actorId, slug, async (tx, id) => {
    if ('edits' in input) {
      const response = await tx.query<{ value: QuestPlanPreview }>('SELECT preview_quest_plan($1,$2,$3) AS value',
        [id, input.expectedVersion, JSON.stringify(input.edits)]);
      return response.rows[0]!.value;
    }
    const { version, waves, quests, writesEnabled } = await snapshot(tx, id);
    const { offset = 0, limit = 50 } = input;
    if (!Number.isSafeInteger(offset) || offset < 0 || (offset && !input.expectedVersion)
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
      throw new DomainError('INVALID_INPUT', 'Use a nonnegative offset, version for later pages and a limit of 1–100.');
    if (input.expectedVersion !== undefined && input.expectedVersion !== version) conflict();
    const ids = Object.keys(quests).sort();
    return {
      version, writesEnabled, waves: Object.values(waves).sort((a, b) => a.position - b.position),
      quests: ids.slice(offset, offset + limit).map((key) => quests[key]!),
      totalQuests: ids.length, nextOffset: offset + limit < ids.length ? offset + limit : null,
    };
  });
}

/** A mismatch aborts the transaction. An unconfirmed commit still requires a fresh read by the caller. */
export function updateQuestPlan(ctx: PgContext, actorId: string, slug: string, input: QuestPlanSave): Promise<SavedQuestPlan> {
  return withPlan(ctx, actorId, slug, async (tx, id) => {
    const result = await tx.query<{ value: QuestPlanPreview }>('SELECT save_quest_plan_guarded($1,$2,$3,$4) AS value',
      [id, input.expectedVersion, JSON.stringify(input.edits), input.previewDigest]);
    const saved = result.rows[0]!.value;
    const stored = await snapshot(tx, id);
    if (stored.version !== saved.version || saved.version === input.expectedVersion || saved.digest !== input.previewDigest) conflict();
    for (const group of ['waves', 'quests'] as const) {
      for (const [key, change] of Object.entries(saved.changes[group])) {
        if (JSON.stringify(stored[group][key] ?? null) !== JSON.stringify(change.after)) conflict();
      }
    }
    return { ...saved, verified: true };
  });
}
