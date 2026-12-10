import { runGauntletForWebhook } from './gauntlet.js';
import type { GauntletOutcome } from '../gauntlet.js';
import {
  entitlementsFromBillingEvent,
  billingGrantPrefix,
  type BillingEvent,
} from '@multiplayer/billing';
import { assertCapability, CAPABILITIES, capabilitiesForOrgRole, DomainError, type Capability } from '@multiplayer/domain';
import type { NormalizedGitHubEvent } from '@multiplayer/github';
import { now } from '../ids.js';
import type { ProjectCampaignContentView, ProjectOverviewView } from '../query-types.js';
import { resolveProjectCampaignContent } from '../project-campaign.js';
import { toTaskSummary } from '../query-types.js';
import { mapTask } from './governance.js';
import { publicationSummaries } from './task-publications.js';
import { findOrgMemberRole, insertGrantsFromPlan, loadPublicProfiles, loadUser, loadVisibleProjectBySlug, requireCapPg } from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';
import { enqueueNotification } from './outbox.js';

export async function applyBillingWebhook(
  ctx: PgContext,
  signature: string,
  rawBody: string,
): Promise<BillingEvent & { duplicate: boolean }> {
  if (!ctx.adapters.billing.verifyWebhook(signature, rawBody)) {
    throw new DomainError('UNAUTHORIZED', 'forged billing webhook');
  }
  const event = ctx.adapters.billing.mapWebhook(rawBody);
  return withService(ctx.servicePool, null, async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO webhook_deliveries (id, source, received_at)
       VALUES ($1, 'billing', $2)
       ON CONFLICT (source, id) DO NOTHING
       RETURNING id`,
      [event.deliveryId, now()],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      return { ...event, duplicate: true };
    }
    const at = now();
    if (event.type === 'subscription_cancelled') {
      await tx.query(
        `UPDATE entitlement_grants
            SET expires_at = $4
          WHERE starts_with(id, $1)
            AND subject_type = $2
            AND subject_id = $3`,
        [billingGrantPrefix(event.id), event.subjectType, event.subjectId, at],
      );
    } else {
      for (const grant of entitlementsFromBillingEvent(event, at)) {
        await tx.query(
          `INSERT INTO entitlement_grants (
             id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)`,
          [
            grant.id,
            grant.source,
            grant.planKey,
            grant.key,
            JSON.stringify(grant.value),
            grant.subjectType,
            grant.subjectId,
            grant.startsAt,
            grant.expiresAt,
            grant.priority,
          ],
        );
      }
    }
    return { ...event, duplicate: false };
  });
}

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
  const duplicate = await withService(ctx.servicePool, null, async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO webhook_deliveries (id, source, received_at)
       VALUES ($1, 'github', $2)
       ON CONFLICT (source, id) DO NOTHING
       RETURNING id`,
      [event.deliveryId, now()],
    );
    return (inserted.rowCount ?? 0) === 0;
  });
  // The delivery is committed first; the Gauntlet records its own request before any provider call.
  const gauntlet = duplicate ? [] : await runGauntletForWebhook(ctx, eventName, payload);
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
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const tasks = await tx.query('SELECT * FROM tasks WHERE project_id = $1', [project.id]);
    const mappedTasks = (tasks.rows as Record<string, unknown>[]).map(mapTask);
    const names = await loadPublicProfiles(tx, mappedTasks.flatMap((task) => task.claim ? [task.claim.userId] : []));
    const publications = await publicationSummaries(tx, project.id);
    return {
      project,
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
