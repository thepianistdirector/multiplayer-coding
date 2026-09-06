import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { requireCapPg } from './authz.js';
import { isTaskReviewDue } from '../task-publication-worker.js';
import {
  isDomainError,
  PROJECT_ROLES,
  ORG_ROLES,
  capabilitiesForProjectRole,
  capabilitiesForOrgRole,
} from '@multiplayer/domain';
import { withActor, type Pool } from './client.js';
import type { AppContract } from '../contract.js';
import type { TaskPublicationWorkerHost, TaskReviewQueueItem } from '../task-publication-worker.js';

/** Explicit existing maintainer actor and project scope; application pool, existing visibility rules. */
export function createPgTaskPublicationWorkerHost(options: {
  pool: Pool;
  app: Pick<AppContract, 'reviewTaskPublication'>;
  actorId: string;
  projectIds: readonly string[];
}): TaskPublicationWorkerHost {
  if (
    !options.actorId.trim() ||
    options.projectIds.length === 0 ||
    options.projectIds.some((id) => !id.trim())
  )
    throw new TypeError('An existing reviewer actor and explicit project scope are required');
  return {
    listDue: (limit, now) => {
      if (
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 10 ||
        !Number.isSafeInteger(now) ||
        now < 0
      )
        throw new TypeError('Invalid bounded queue query');
      return withActor(options.pool, options.actorId, async (tx) => {
        const rows = await tx.query(
          `SELECT id, project_id, status, review ->> 'status' AS review_status,
          (review_attempt ->> 'retryAfter')::bigint AS retry_after
        FROM task_publications
        WHERE project_id = ANY($1::text[]) AND status = 'SUBMITTED'
          AND (review ->> 'status' = 'PENDING' OR
            (review ->> 'status' = 'RUNNING' AND (review_attempt ->> 'retryAfter')::bigint <= $2))
        ORDER BY created_at, id LIMIT $3`,
          [options.projectIds, now, limit],
        );
        return rows.rows.map((row): TaskReviewQueueItem => ({
          id: String(row.id),
          projectId: String(row.project_id),
          status: row.status,
          reviewStatus: row.review_status,
          retryAfter: row.retry_after === null ? null : Number(row.retry_after),
        }));
      });
    },
    review: (id) => options.app.reviewTaskPublication(options.actorId, id),
  };
}

/**
 * Server-only platform queue. The trusted pool reads candidate metadata only; review content
 * and mutations use PgApp's ordinary application pool as the recorded submitting creator.
 * Review evidence identifies the Tanduna Codex process, never a model owned by that creator.
 */
export function createPlatformPublicTaskPublicationWorkerHost(options: {
  queuePool: Pool;
  app: Pick<AppContract, 'reviewTaskPublication'>;
}): TaskPublicationWorkerHost {
  const queuedCreators = new Map<string, string>();
  // Same project/org capability sources as requireCapPg; platform-admin flags do not confer this project capability.
  const projectRoles = PROJECT_ROLES.filter((role) =>
    capabilitiesForProjectRole(role).has('task.create'),
  );
  const orgRoles = ORG_ROLES.filter((role) => capabilitiesForOrgRole(role).has('task.create'));
  return {
    async listDue(limit, now) {
      if (
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 10 ||
        !Number.isSafeInteger(now) ||
        now < 0
      )
        throw new TypeError('Invalid bounded queue query');
      queuedCreators.clear();
      const rows = await options.queuePool.query(
        `SELECT publication.id, publication.project_id, publication.created_by
         FROM task_publications publication
         JOIN projects project ON project.id = publication.project_id
         WHERE project.visibility = 'PUBLIC' AND publication.status = 'SUBMITTED'
           AND (EXISTS (SELECT 1 FROM project_members creator_role
             WHERE creator_role.project_id = project.id AND creator_role.user_id = publication.created_by
               AND creator_role.role = ANY($3::text[]))
             OR EXISTS (SELECT 1 FROM org_members creator_org_role
               WHERE creator_org_role.organization_id = project.organization_id
                 AND creator_org_role.user_id = publication.created_by
                 AND creator_org_role.role = ANY($4::text[])))
           AND (publication.review ->> 'status' = 'PENDING' OR
             (publication.review ->> 'status' = 'RUNNING'
               AND (publication.review_attempt ->> 'retryAfter')::bigint <= $1))
         ORDER BY publication.created_at, publication.id LIMIT $2`,
        [now, limit, projectRoles, orgRoles],
      );
      return rows.rows.map((row): TaskReviewQueueItem => {
        const id = String(row.id);
        queuedCreators.set(id, String(row.created_by));
        // Due eligibility was checked by SQL; the existing mutation rechecks current state/CAS.
        return {
          id,
          projectId: String(row.project_id),
          status: 'SUBMITTED',
          reviewStatus: 'PENDING',
          retryAfter: null,
        };
      });
    },
    async review(id) {
      const actorId = queuedCreators.get(id);
      if (!actorId) throw new Error('Publication was not selected in this bounded sweep');
      queuedCreators.delete(id);
      // Avoid processing a project made non-public after the global queue was read.
      const current = await options.queuePool.query(
        `SELECT publication.id FROM task_publications publication
         JOIN projects project ON project.id = publication.project_id
         WHERE publication.id = $1 AND publication.created_by = $2 AND project.visibility = 'PUBLIC'`,
        [id, actorId],
      );
      if (!current.rowCount) throw new Error('Publication is no longer in the public queue');
      return options.app.reviewTaskPublication(actorId, id);
    },
  };
}

/** Public entry metadata is already readable; pending content stays in ordinary actor contexts. */
export function createPublicEntryTaskPublicationWorkerHost(options: {
  pool: Pool;
  app: Pick<AppContract, 'reviewTaskPublication'>;
  cursorFile: string;
  /** Discovery rows, distinct from the review batch; deliberately bounded. */
  scanLimit?: number;
}): TaskPublicationWorkerHost {
  const scanLimit = options.scanLimit ?? 25;
  if (
    !isAbsolute(options.cursorFile) ||
    !Number.isInteger(scanLimit) ||
    scanLimit < 1 ||
    scanLimit > 25
  )
    throw new TypeError('An absolute cursor file and discovery limit1–25 are required');
  const projectRoles = PROJECT_ROLES.filter((role) =>
    capabilitiesForProjectRole(role).has('task.create'),
  );
  const selected = new Map<string, { actorId: string; projectId: string }>();
  async function metadata(actorId: string, projectId: string, id: string, now: number) {
    return withActor(options.pool, actorId, async (tx) => {
      const project = await tx.query(
        "SELECT id FROM projects WHERE id=$1 AND visibility='PUBLIC'",
        [projectId],
      );
      if (!project.rowCount) return null;
      await requireCapPg(tx, actorId, projectId, 'task.create');
      const rows = await tx.query(
        `SELECT id, project_id, created_by, status, review->>'status' AS review_status,
        (review_attempt->>'retryAfter')::bigint AS retry_after
        FROM task_publications WHERE id=$1 AND project_id=$2`,
        [id, projectId],
      );
      const row = rows.rows[0];
      if (!row) return null;
      const item: TaskReviewQueueItem = {
        id: String(row.id),
        projectId: String(row.project_id),
        status: row.status,
        reviewStatus: row.review_status,
        retryAfter: row.retry_after == null ? null : Number(row.retry_after),
      };
      return isTaskReviewDue(item, now) ? { item, creatorId: String(row.created_by) } : null;
    });
  }
  function unavailable(error: unknown) {
    return isDomainError(error) && (error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND');
  }
  return {
    async listDue(limit, now) {
      if (
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 10 ||
        !Number.isSafeInteger(now) ||
        now < 0
      )
        throw new TypeError('Invalid bounded queue query');
      selected.clear();
      const after = await readDiscoveryCursor(options.cursorFile);
      const page = (cursor: string | null) =>
        withActor(
          options.pool,
          null,
          async (tx) =>
            (
              await tx.query(
                `
        WITH candidates AS (
          SELECT DISTINCT e.publication_id COLLATE "C" AS id, e.project_id
          FROM task_publication_entries e JOIN projects p ON p.id=e.project_id
          WHERE p.visibility='PUBLIC' AND e.state='SUBMITTED' AND e.publication_id IS NOT NULL
            AND ($1::text IS NULL OR e.publication_id COLLATE "C">$1::text COLLATE "C")
          ORDER BY id LIMIT $2
        )
        SELECT c.id,c.project_id,m.user_id AS member_id FROM candidates c
        LEFT JOIN LATERAL (
          SELECT user_id FROM project_members WHERE project_id=c.project_id AND role=ANY($3::text[])
          ORDER BY CASE role WHEN 'OWNER' THEN 0 WHEN 'ADMIN' THEN 1 ELSE 2 END, user_id COLLATE "C" LIMIT 1
        ) m ON true ORDER BY c.id COLLATE "C"`,
                [cursor, scanLimit, projectRoles],
              )
            ).rows,
        );
      let candidates = await page(after);
      if (!candidates.length && after !== null) candidates = await page(null);
      const due: TaskReviewQueueItem[] = [];
      for (const row of candidates) {
        const id = String(row.id),
          projectId = String(row.project_id);
        // Checkpoint only visited rows. Pending/RUNNING source records survive interruption.
        await writeDiscoveryCursor(options.cursorFile, id);
        if (!row.member_id) continue;
        try {
          const discovered = await metadata(String(row.member_id), projectId, id, now);
          if (!discovered) continue;
          const current = await metadata(discovered.creatorId, projectId, id, now);
          if (!current || current.creatorId !== discovered.creatorId) continue;
          selected.set(id, { actorId: current.creatorId, projectId });
          due.push(current.item);
          if (due.length >= limit) break;
        } catch (error) {
          if (!unavailable(error)) throw error;
        }
      }
      return due;
    },
    async review(id) {
      const candidate = selected.get(id);
      selected.delete(id);
      if (!candidate) throw new Error('Publication was not selected in this bounded sweep');
      const current = await metadata(candidate.actorId, candidate.projectId, id, Date.now());
      if (!current || current.creatorId !== candidate.actorId)
        throw new Error('Publication is no longer due in the public queue');
      return options.app.reviewTaskPublication(candidate.actorId, id);
    },
  };
}

async function readDiscoveryCursor(file: string): Promise<string | null> {
  try {
    const raw = await readFile(file, 'utf8');
    if (raw.length > 1024) throw new Error('Invalid public review discovery cursor');
    const value: unknown = JSON.parse(raw);
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).length !== 2 ||
      !('version' in value) ||
      value.version !== 1 ||
      !('after' in value) ||
      typeof value.after !== 'string' ||
      !value.after ||
      value.after.length > 160
    )
      throw new Error('Invalid public review discovery cursor');
    return value.after;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
async function writeDiscoveryCursor(file: string, after: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({ version: 1, after }), { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}
