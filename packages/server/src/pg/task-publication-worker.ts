import {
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
