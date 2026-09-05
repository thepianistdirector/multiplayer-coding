import {
  entitlementsFromBillingEvent,
  billingGrantPrefix,
  type BillingEvent,
} from '@multiplayer/billing';
import {
  applyLedgerEntry,
  assertCapability,
  assertNoWithdrawal,
  CAPABILITIES,
  capabilitiesForOrgRole,
  DomainError,
  type Capability,
} from '@multiplayer/domain';
import type { NormalizedGitHubEvent } from '@multiplayer/github';
import { createId, now } from '../ids.js';
import type {
  BuildJam,
  CreditAccount,
  JamScore,
  JamSubmission,
  JamTeam,
  JamTrack,
  LedgerEntry,
  Release,
  Task,
} from '../models.js';
import type {
  JamDetailView,
  JamSummary,
  ProjectCampaignContentView,
  ProjectOverviewView,
  ProjectReleaseListView,
  ProjectTreasuryView,
  ScopedReleaseView,
  TreasuryLedgerView,
} from '../query-types.js';
import { resolveProjectCampaignContent } from '../project-campaign.js';
import { toJamSummary, toReleaseSummary, toTaskSummary } from '../query-types.js';
import {
  asEpoch,
  findOrgMemberRole,
  insertGrantsFromPlan,
  isUniqueViolation,
  loadProjectById,
  loadPublicProfiles,
  loadUser,
  loadVisibleProjectBySlug,
  platformCapabilitiesPg,
  requireCapPg,
  requireViewPg,
} from './authz.js';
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
): Promise<NormalizedGitHubEvent & { duplicate: boolean }> {
  if (!ctx.adapters.github.verifyWebhook(signature, rawBody)) {
    throw new DomainError('UNAUTHORIZED', 'forged github webhook');
  }
  if (!deliveryId) {
    throw new DomainError('INVALID_INPUT', 'GitHub delivery id is required');
  }
  const payload = JSON.parse(rawBody) as Record<string, unknown>;
  const event = ctx.adapters.github.normalizeWebhook(eventName, payload, deliveryId);
  return withService(ctx.servicePool, null, async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO webhook_deliveries (id, source, received_at)
       VALUES ($1, 'github', $2)
       ON CONFLICT (source, id) DO NOTHING
       RETURNING id`,
      [event.deliveryId, now()],
    );
    return { ...event, duplicate: (inserted.rowCount ?? 0) === 0 };
  });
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

export async function creditTreasury(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  amountMicro: number,
  reason: string,
): Promise<CreditAccount> {
  return withActor(ctx.pool, actorId, async (tx) => {
    await requireCapPg(tx, actorId, projectId, 'treasury.manage');
    assertNoWithdrawal(reason);
    const accountRow = await tx.query(
      `SELECT * FROM credit_accounts
       WHERE owner_type = 'project' AND owner_id = $1
       FOR UPDATE`,
      [projectId],
    );
    const account = accountRow.rows[0] as Record<string, unknown> | undefined;
    if (!account) throw new DomainError('NOT_FOUND', 'Treasury not found');
    const accountId = asText(account.id, 'id');
    const derivedBefore = await ledgerBalance(tx, accountId);
    applyLedgerEntry(derivedBefore, amountMicro);
    await tx.query(
      `INSERT INTO credit_ledger (id, account_id, amount_micro, reason, created_at, actor_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [createId('led'), accountId, amountMicro, reason, now(), actorId],
    );
    const balanceMicro = await ledgerBalance(tx, accountId);
    return {
      id: accountId,
      ownerType: asOwnerType(asText(account.owner_type, 'ownerType')),
      ownerId: asText(account.owner_id, 'ownerId'),
      balanceMicro,
    };
  });
}

export async function createJam(
  ctx: PgContext,
  actorId: string,
  input: { slug: string; name: string; description: string; startsAt: number; endsAt: number },
): Promise<BuildJam> {
  return withActor(ctx.pool, actorId, async (tx) => {
    await requirePlatformCap(tx, actorId, 'jam.host');
    const jam: BuildJam = {
      id: createId('jam'),
      slug: input.slug,
      name: input.name,
      description: input.description,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      sponsorUserId: actorId,
    };
    try {
      await tx.query(
        `INSERT INTO jams (id, slug, name, description, starts_at, ends_at, sponsor_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [jam.id, jam.slug, jam.name, jam.description, jam.startsAt, jam.endsAt, jam.sponsorUserId],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('CONFLICT', 'Jam slug taken');
      throw error;
    }
    return jam;
  });
}

export async function addJamTrack(
  ctx: PgContext,
  actorId: string,
  jamId: string,
  name: string,
): Promise<JamTrack> {
  return withActor(ctx.pool, actorId, async (tx) => {
    const jam = await loadJam(tx, jamId);
    await requirePlatformCap(tx, actorId, 'jam.host');
    const actor = await loadUser(tx, actorId);
    if (jam.sponsorUserId !== actorId && !actor.isPlatformAdmin) {
      throw new DomainError('FORBIDDEN', 'Missing capability', { required: 'jam.host' });
    }
    const track: JamTrack = { id: createId('trk'), jamId, name };
    await tx.query('INSERT INTO jam_tracks (id, jam_id, name) VALUES ($1, $2, $3)', [
      track.id,
      track.jamId,
      track.name,
    ]);
    return track;
  });
}

export async function registerJamTeam(
  ctx: PgContext,
  userId: string,
  jamId: string,
  name: string,
  projectId: string,
): Promise<JamTeam> {
  return withActor(ctx.pool, userId, async (tx) => {
    const jam = await loadJam(tx, jamId);
    const project = await loadProjectById(tx, projectId);
    await requireViewPg(tx, userId, project);
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      JSON.stringify([jamId, projectId]),
    ]);
    const existing = await tx.query(
      `SELECT * FROM jam_teams
       WHERE jam_id = $1 AND project_id = $2 AND name = $3
       ORDER BY id
       LIMIT 1`,
      [jamId, projectId, name],
    );
    const existingRow = existing.rows[0] as Record<string, unknown> | undefined;
    if (existingRow) return mapJamTeam(existingRow);
    const team: JamTeam = { id: createId('team'), jamId, name, projectId };
    await tx.query(
      `INSERT INTO jam_teams (id, jam_id, name, project_id) VALUES ($1, $2, $3, $4)`,
      [team.id, team.jamId, team.name, team.projectId],
    );
    const at = now();
    if (at >= jam.startsAt && at <= jam.endsAt) {
      await withService(ctx.servicePool, userId, (serviceTx) =>
        insertGrantsFromPlan(serviceTx, {
          source: 'build_jam',
          planKey: 'project_boost',
          subjectType: 'project',
          subjectId: projectId,
          startsAt: jam.startsAt,
          expiresAt: jam.endsAt,
        }),
      );
    }
    return team;
  });
}

export async function listOwnJamTeams(
  ctx: PgContext,
  userId: string,
  jamId: string,
): Promise<JamTeam[]> {
  return withActor(ctx.pool, userId, async (tx) => {
    await loadJam(tx, jamId);
    const user = await loadUser(tx, userId);
    const result = await tx.query(
      `SELECT DISTINCT ON (team.project_id) team.*
       FROM jam_teams team
       WHERE team.jam_id = $1
         AND team.name = $2
       ORDER BY team.project_id, team.id`,
      [jamId, `${user.username}-team`],
    );
    return (result.rows as Record<string, unknown>[]).map(mapJamTeam);
  });
}

export async function submitJam(
  ctx: PgContext,
  userId: string,
  teamId: string,
  title: string,
  demoUrl: string,
): Promise<JamSubmission> {
  return withActor(ctx.pool, userId, async (tx) => {
    const team = await loadJamTeam(tx, teamId);
    const project = await loadProjectById(tx, team.projectId);
    await requireViewPg(tx, userId, project);
    const submission: JamSubmission = {
      id: createId('sub'),
      jamId: team.jamId,
      teamId: team.id,
      projectId: team.projectId,
      title,
      demoUrl,
      releaseId: null,
    };
    await tx.query(
      `INSERT INTO jam_submissions (
         id, jam_id, team_id, project_id, title, demo_url, release_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        submission.id,
        submission.jamId,
        submission.teamId,
        submission.projectId,
        submission.title,
        submission.demoUrl,
        submission.releaseId,
      ],
    );
    return submission;
  });
}

export async function scoreSubmission(
  ctx: PgContext,
  judgeId: string,
  submissionId: string,
  score: number,
  rubric: string,
): Promise<JamScore> {
  return withActor(ctx.pool, judgeId, async (tx) => {
    const submission = await loadJamSubmission(tx, submissionId);
    const jam = await loadJam(tx, submission.jamId);
    await requirePlatformCap(tx, judgeId, 'jam.host');
    const judge = await loadUser(tx, judgeId);
    if (jam.sponsorUserId !== judgeId && !judge.isPlatformAdmin) {
      throw new DomainError('FORBIDDEN', 'Missing capability', { required: 'jam.host' });
    }
    await tx.query(
      `INSERT INTO jam_scores (submission_id, judge_user_id, score, rubric)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (submission_id, judge_user_id)
       DO UPDATE SET score = EXCLUDED.score, rubric = EXCLUDED.rubric`,
      [submissionId, judgeId, score, rubric],
    );
    return { submissionId, judgeUserId: judgeId, score, rubric };
  });
}

export async function jamGallery(
  ctx: PgContext,
  jamId: string,
): Promise<Array<JamSubmission & { averageScore: number }>> {
  return withActor(ctx.pool, null, async (tx) => {
    const submissions = await tx.query('SELECT * FROM jam_submissions WHERE jam_id = $1', [jamId]);
    const rows = submissions.rows as Record<string, unknown>[];
    if (rows.length === 0) return [];
    const ids = rows.map((row) => asText(row.id, 'id'));
    const scores = await tx.query<{ submission_id: string; score: number | string }>(
      'SELECT submission_id, score FROM jam_scores WHERE submission_id = ANY($1::text[])',
      [ids],
    );
    const bySubmission = new Map<string, number[]>();
    for (const score of scores.rows) {
      const list = bySubmission.get(score.submission_id) ?? [];
      list.push(asEpoch(score.score));
      bySubmission.set(score.submission_id, list);
    }
    return rows.map((row) => {
      const submission = mapJamSubmission(row);
      return {
        ...submission,
        averageScore: average(bySubmission.get(submission.id) ?? []) ?? 0,
      };
    });
  });
}

export async function createRelease(
  ctx: PgContext,
  userId: string,
  projectId: string,
  input: { title: string; tag: string; body: string },
): Promise<Release> {
  return withActor(ctx.pool, userId, async (tx) => {
    await requireCapPg(tx, userId, projectId, 'release.publish');
    const release: Release = {
      id: createId('rel'),
      projectId,
      title: input.title,
      tag: input.tag,
      body: input.body,
      createdAt: now(),
    };
    await tx.query(
      `INSERT INTO releases (id, project_id, title, tag, body, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [release.id, release.projectId, release.title, release.tag, release.body, release.createdAt],
    );
    return release;
  });
}

export async function listPublicJams(ctx: PgContext): Promise<JamSummary[]> {
  return withActor(ctx.pool, null, async (tx) => {
    const result = await tx.query('SELECT * FROM jams ORDER BY starts_at DESC, id ASC');
    return (result.rows as Record<string, unknown>[]).map((row) => toJamSummary(mapJam(row)));
  });
}

export async function getJamBySlug(ctx: PgContext, jamSlug: string): Promise<JamDetailView> {
  return withActor(ctx.pool, null, async (tx) => {
    const result = await tx.query('SELECT * FROM jams WHERE slug = $1', [jamSlug]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Jam not found');
    const jam = mapJam(row);
    const tracks = await tx.query<{ id: string; name: string }>(
      'SELECT id, name FROM jam_tracks WHERE jam_id = $1',
      [jam.id],
    );
    const submissions = await tx.query('SELECT * FROM jam_submissions WHERE jam_id = $1', [jam.id]);
    const subRows = submissions.rows as Record<string, unknown>[];
    const ids = subRows.map((item) => asText(item.id, 'id'));
    const scores =
      ids.length === 0
        ? []
        : (
            await tx.query<{ submission_id: string; score: number | string }>(
              'SELECT submission_id, score FROM jam_scores WHERE submission_id = ANY($1::text[])',
              [ids],
            )
          ).rows;
    const bySubmission = new Map<string, number[]>();
    for (const score of scores) {
      const list = bySubmission.get(score.submission_id) ?? [];
      list.push(asEpoch(score.score));
      bySubmission.set(score.submission_id, list);
    }
    return {
      jam: toJamSummary(jam),
      tracks: tracks.rows.map((track) => ({ id: track.id, name: track.name })),
      gallery: subRows.map((item) => {
        const submission = mapJamSubmission(item);
        return {
          id: submission.id,
          title: submission.title,
          demoUrl: submission.demoUrl,
          averageScore: average(bySubmission.get(submission.id) ?? []) ?? 0,
        };
      }),
    };
  });
}

export async function getProjectTreasury(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectTreasuryView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const account = await tx.query<{ id: string }>(
      `SELECT id FROM credit_accounts WHERE owner_type = 'project' AND owner_id = $1`,
      [project.id],
    );
    const accountId = account.rows[0]?.id;
    const balanceMicro = accountId ? await ledgerBalance(tx, accountId) : 0;
    return { project, balanceMicro };
  });
}

export async function listProjectReleases(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectReleaseListView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM releases WHERE project_id = $1', [project.id]);
    return {
      project,
      releases: (result.rows as Record<string, unknown>[]).map((row) =>
        toReleaseSummary(mapRelease(row)),
      ),
    };
  });
}

export async function getScopedRelease(
  ctx: PgContext,
  projectSlug: string,
  releaseId: string,
  viewerId: string | null,
): Promise<ScopedReleaseView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const result = await tx.query('SELECT * FROM releases WHERE id = $1 AND project_id = $2', [
      releaseId,
      project.id,
    ]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Release not found');
    return { project, release: toReleaseSummary(mapRelease(row)) };
  });
}

export async function listPublicProjectOverview(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectOverviewView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const tasks = await tx.query('SELECT * FROM tasks WHERE project_id = $1', [project.id]);
    const releases = await tx.query('SELECT * FROM releases WHERE project_id = $1', [project.id]);
    const mappedTasks = (tasks.rows as Record<string, unknown>[]).map(mapTaskRow);
    const names = await loadPublicProfiles(tx, mappedTasks.flatMap((task) => task.claim ? [task.claim.userId] : []));
    return {
      project,
      tasks: mappedTasks.map((task) => toTaskSummary(task, task.claim ? names.get(task.claim.userId) : undefined)),
      releases: (releases.rows as Record<string, unknown>[]).map((row) =>
        toReleaseSummary(mapRelease(row)),
      ),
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

export async function listTreasuryLedger(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<TreasuryLedgerView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const account = await tx.query<{ id: string }>(
      `SELECT id FROM credit_accounts WHERE owner_type = 'project' AND owner_id = $1`,
      [project.id],
    );
    const accountId = account.rows[0]?.id;
    if (!accountId) return { project, entries: [] };
    const result = await tx.query('SELECT * FROM credit_ledger WHERE account_id = $1 ORDER BY created_at', [
      accountId,
    ]);
    const entries: LedgerEntry[] = (result.rows as Record<string, unknown>[]).map((row) => ({
      id: asText(row.id, 'id'),
      accountId: asText(row.account_id, 'accountId'),
      amountMicro: asEpoch(row.amount_micro),
      reason: asText(row.reason, 'reason'),
      createdAt: asEpoch(row.created_at),
      actorUserId:
        row.actor_user_id === null || row.actor_user_id === undefined
          ? null
          : asText(row.actor_user_id, 'actorUserId'),
    }));
    return { project, entries };
  });
}

function mapRelease(row: Record<string, unknown>): Release {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    title: asText(row.title, 'title'),
    tag: asText(row.tag, 'tag'),
    body: asText(row.body, 'body'),
    createdAt: asEpoch(row.created_at),
  };
}

function mapTaskRow(row: Record<string, unknown>) {
  const fields = row.fields;
  if (!fields || typeof fields !== 'object') {
    throw new DomainError('INVALID_STATE', 'Invalid task fields');
  }
  const parsed = fields as { acceptanceCriteria?: unknown };
  return {
    id: asText(row.id, 'id'),
    title: asText(row.title, 'title'),
    status: asText(row.status, 'status'),
    revision: asEpoch(row.revision),
    revisionHash: asText(row.revision_hash, 'revisionHash'),
    projectId: asText(row.project_id, 'projectId'),
    claim: (row.claim ?? null) as Task['claim'],
    modelRequirement: (row.model_requirement ?? null) as Task['modelRequirement'],
    fields: {
      acceptanceCriteria: Array.isArray(parsed.acceptanceCriteria)
        ? parsed.acceptanceCriteria.filter((item): item is string => typeof item === 'string')
        : [],
    },
  };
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

async function requirePlatformCap(
  tx: PoolClient,
  userId: string,
  cap: Capability,
): Promise<void> {
  assertCapability(await platformCapabilitiesPg(tx, userId), cap);
}

async function loadJam(tx: PoolClient, jamId: string): Promise<BuildJam> {
  const result = await tx.query('SELECT * FROM jams WHERE id = $1', [jamId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Jam not found');
  return mapJam(row);
}

async function loadJamTeam(tx: PoolClient, teamId: string): Promise<JamTeam> {
  const result = await tx.query('SELECT * FROM jam_teams WHERE id = $1', [teamId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Team not found');
  return mapJamTeam(row);
}

async function loadJamSubmission(tx: PoolClient, submissionId: string): Promise<JamSubmission> {
  const result = await tx.query('SELECT * FROM jam_submissions WHERE id = $1', [submissionId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Submission not found');
  return mapJamSubmission(row);
}

async function ledgerBalance(tx: PoolClient, accountId: string): Promise<number> {
  const result = await tx.query<{ balance_micro: number | string | bigint }>(
    `SELECT COALESCE(SUM(amount_micro), 0)::bigint AS balance_micro
     FROM credit_ledger
     WHERE account_id = $1`,
    [accountId],
  );
  return asEpoch(result.rows[0]?.balance_micro ?? 0);
}

function mapJam(row: Record<string, unknown>): BuildJam {
  return {
    id: asText(row.id, 'id'),
    slug: asText(row.slug, 'slug'),
    name: asText(row.name, 'name'),
    description: asText(row.description, 'description'),
    startsAt: asEpoch(row.starts_at),
    endsAt: asEpoch(row.ends_at),
    sponsorUserId: asText(row.sponsor_user_id, 'sponsorUserId'),
  };
}

function mapJamTeam(row: Record<string, unknown>): JamTeam {
  return {
    id: asText(row.id, 'id'),
    jamId: asText(row.jam_id, 'jamId'),
    name: asText(row.name, 'name'),
    projectId: asText(row.project_id, 'projectId'),
  };
}

function mapJamSubmission(row: Record<string, unknown>): JamSubmission {
  return {
    id: asText(row.id, 'id'),
    jamId: asText(row.jam_id, 'jamId'),
    teamId: asText(row.team_id, 'teamId'),
    projectId: asText(row.project_id, 'projectId'),
    title: asText(row.title, 'title'),
    demoUrl: asText(row.demo_url, 'demoUrl'),
    releaseId:
      row.release_id === null || row.release_id === undefined
        ? null
        : asText(row.release_id, 'releaseId'),
  };
}

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asOwnerType(value: string): CreditAccount['ownerType'] {
  if (value === 'project' || value === 'organization') return value;
  throw new DomainError('INVALID_STATE', 'Invalid credit account owner type');
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
