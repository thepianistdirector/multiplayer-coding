import { queueWebhook, withGauntletWrite } from './gauntlet.js';
import type { GauntletOutcome } from '../gauntlet.js';
import { assertCapability, CAPABILITIES, capabilitiesForOrgRole, DomainError, type Capability } from '@multiplayer/domain';
import type { NormalizedGitHubEvent } from '@multiplayer/github';
import { now } from '../ids.js';
import type { QuestPlanWave } from '../quest-plan.js';
import type { ProjectCampaignContentView, ProjectOverviewView } from '../query-types.js';
import { resolveProjectCampaignContent } from '../project-campaign.js';
import { toTaskSummary } from '../query-types.js';
import { mapTask } from './governance.js';
import { CLAIMABLE } from './task-list-page.js';
import { withProgressSnapshot } from './project-progress.js';
import { publicationSummaries } from './task-publications.js';
import { findOrgMemberRole, insertGrantsFromPlan, loadPublicProfiles, loadUser, loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';
import { enqueueNotification } from './outbox.js';

export async function applyGitHubWebhook(
  ctx: PgContext,
  signature: string,
  eventName: string,
  rawBody: string,
  deliveryId: string,
): Promise<NormalizedGitHubEvent & { duplicate: boolean; gauntlet: GauntletOutcome[] }> {
  if (!ctx.adapters.github.verifyWebhook(signature, rawBody)) {
    throw new DomainError('UNAUTHORIZED', 'forged github webhook');
  }
  if (!deliveryId) {
    throw new DomainError('INVALID_INPUT', 'GitHub delivery id is required');
  }
  const payload = JSON.parse(rawBody) as Record<string, unknown>;
  const event = ctx.adapters.github.normalizeWebhook(eventName, payload, deliveryId);
  const { duplicate, run } = await withGauntletWrite(ctx, async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO webhook_deliveries (id, source, received_at)
       VALUES ($1, 'github', $2)
       ON CONFLICT (source, id) DO NOTHING
       RETURNING id`,
      [event.deliveryId, now()],
    );
    if (!inserted.rowCount) return { duplicate: true, run: null };
    return { duplicate: false, run: await queueWebhook(ctx, tx, eventName, payload) };
  });
  const gauntlet = run ? await run() : [];
  return { ...event, duplicate, gauntlet };
}

export async function applyPlan(
  ctx: PgContext,
  actorUserId: string,
  subjectType: 'user' | 'project' | 'organization',
  subjectId: string,
  planKey: 'builder_plus' | 'project_boost' | 'project_scale',
): Promise<void> {
  await withActor(ctx.pool, actorUserId, async (tx) => {
    if (subjectType === 'user') {
      const actor = await loadUser(tx, actorUserId);
      if (actorUserId !== subjectId && !actor.isPlatformAdmin) {
        throw new DomainError('FORBIDDEN', 'Missing capability', { required: 'plan.apply' });
      }
    } else if (subjectType === 'organization') {
      const actor = await loadUser(tx, actorUserId);
      const caps = new Set<Capability>();
      const memberRole = await findOrgMemberRole(tx, subjectId, actorUserId);
      if (memberRole) {
        for (const capability of capabilitiesForOrgRole(memberRole)) caps.add(capability);
      }
      if (actor.isPlatformAdmin) {
        for (const capability of CAPABILITIES) caps.add(capability);
      }
      assertCapability(caps, 'plan.apply');
    } else {
      await requireCapPg(tx, actorUserId, subjectId, 'plan.apply');
    }
  });
  const source =
    subjectType === 'user'
      ? 'personal_plan'
      : subjectType === 'organization'
        ? 'organization'
        : 'project_plan';
  await withService(ctx.servicePool, actorUserId, (tx) =>
    insertGrantsFromPlan(tx, {
      source,
      planKey,
      subjectType,
      subjectId,
      startsAt: 0,
      expiresAt: null,
    }),
  );
}

export async function listPublicProjectOverview(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectOverviewView> {
  return withProgressSnapshot(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    // Reuse the board's condition in the same viewer-scoped read, including closed prerequisites.
    const tasks = await tx.query(
      `SELECT t.*, ${CLAIMABLE} AS quest_available
       FROM tasks t LEFT JOIN task_publication_entries e ON e.task_id = t.id
       WHERE t.project_id = $1`,
      [project.id],
    );
    const rows = tasks.rows as Record<string, unknown>[];
    const mappedTasks = rows.map(mapTask);
    const names = await loadPublicProfiles(tx, mappedTasks.flatMap((task) => task.claim ? [task.claim.userId] : []));
    const publications = await publicationSummaries(tx, project.id);
    const { rows: [layout] } = await tx.query<{ waves: Record<string, QuestPlanWave> | null }>(
      'SELECT current_quest_waves($1) AS waves', [project.id]);
    return {
      ...(layout?.waves ? { questWaves: Object.values(layout.waves).sort((a, b) => a.position - b.position) } : {}),
      project,
      availableTaskIds: rows.filter((row) => row.quest_available === true).map((row) => String(row.id)),
      tasks: mappedTasks.map((task) => ({
        ...toTaskSummary(task, task.claim ? names.get(task.claim.userId) : undefined),
        ...(publications.has(task.id) ? { publication: publications.get(task.id)! } : {}),
      })),
    };
  });
}

export async function getProjectCampaignContent(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectCampaignContentView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query<{
      cover_alt_text: unknown;
      campaign_links: unknown;
      campaign_story_sections: unknown;
    }>(
      `SELECT cover_alt_text, campaign_links, campaign_story_sections
       FROM projects
       WHERE id = $1`,
      [project.id],
    );
    const row = result.rows[0];
    if (!row) throw new DomainError('NOT_FOUND', 'Project not found');
    return resolveProjectCampaignContent(
      project,
      {
        coverAltText: row.cover_alt_text,
        links: row.campaign_links,
        storySections: row.campaign_story_sections,
      },
      ctx.adapters.storage,
    );
  });
}

/** Enqueue a user notification in the same transaction; the outbox drainer writes the row. */
export async function enqueueUserNotification(
  tx: PoolClient,
  userId: string,
  title: string,
  body: string,
): Promise<void> {
  if (!userId) return;
  await enqueueNotification(tx, { userId, title, body });
}
