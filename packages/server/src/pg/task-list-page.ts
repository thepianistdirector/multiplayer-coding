import type { ProjectTaskPage, TaskPageRequest } from '../task-list-page.js';
import { decodeTaskCursor, normalizeTaskPage, taskPageNavigation } from '../task-list-page.js';
import { toTaskSummary } from '../query-types.js';
import type { TaskPublicationSummary } from '../task-publication-types.js';
import { asEpoch, loadPublicProfiles, loadVisibleProjectBySlug } from './authz.js';
import type { Task } from '../models.js';
import type { PublicQuest, PublicQuestFacets, PublicQuestPage, PublicQuestQuery } from '../public-quests.js';
import { type PgContext, type PoolClient, withActor } from './client.js';

// The card query uses the same rules over a single batch of visible work.
export const CANDIDATE = `t.status IN ('BACKLOG', 'READY') AND (t.claim IS NULL OR t.claim = 'null'::jsonb)
  AND e.state IN ('PUBLISHED', 'LEGACY_UNREVIEWED')`;
export const UNFINISHED = `pt.status IS DISTINCT FROM 'DONE' AND pt.status IS DISTINCT FROM 'CANCELLED'`;

/**
 * A quest a contributor can claim now: published, unheld, every prerequisite done or cancelled.
 * Reads `tasks t` and `task_publication_entries e`.
 */
export const CLAIMABLE = `(${CANDIDATE}
  AND NOT EXISTS (
    SELECT 1 FROM task_publications tp
    CROSS JOIN LATERAL jsonb_array_elements(tp.request->'snapshot'->'tasks') d(item)
    CROSS JOIN LATERAL jsonb_array_elements_text(d.item->'dependsOnTaskIds') dep(id)
    LEFT JOIN tasks pt ON pt.id = dep.id
    WHERE tp.id = e.publication_id AND d.item->>'taskId' = t.id
      AND ${UNFINISHED}))`;

/** The task columns a summary shows (no body, fence detail or planning evidence), read by key from fields. */
const TASK_SUMMARY_COLUMNS = `t.id, t.project_id, t.title, t.status, t.revision, t.revision_hash,
              t.claim, t.model_requirement, t.planning_requirements, t.supersession, ${CLAIMABLE} AS quest_available,
              t.fields->'acceptanceCriteria' AS quest_acceptance_criteria, t.fields->>'goal' AS quest_goal,
              t.fields->'requiredCommands' AS quest_required_commands, t.fields->'allowedPaths' AS quest_allowed_paths`;

/** Detail reads retain saved wave dates. Compact lists continue to return only the wave name and position. */
export async function taskPublicationDetails(tx: PoolClient, projectId: string, taskId: string) {
  return (await pagePublications(tx, projectId, [taskId], true)).get(taskId);
}

/** Read only the placement and provenance of the requested tasks, under the caller's row policies. */
async function pagePublications(
  tx: PoolClient,
  projectId: string | null,
  ids: string[],
  includeDates = false,
): Promise<Map<string, TaskPublicationSummary>> {
  if (!ids.length) return new Map();
  const result = await tx.query(
    `
    SELECT e.task_id, e.state, e.publication_id,
      p.review->>'status' AS review_status,
      CASE WHEN p.review->>'status' IN ('PASSED', 'CHANGES_REQUESTED') THEN p.review->'evidence'->>'kind' END AS evidence_kind,
      p.request->>'snapshotHash' AS snapshot_hash,
      detail.ordinality AS roadmap_position, detail.item->'dependsOnTaskIds' AS dependencies,
      wave.item->>'id' AS wave_id, wave.item->>'name' AS wave_name, wave.ordinality AS wave_position,
      wave.item->>'startsOn' AS starts_on, wave.item->>'endsOn' AS ends_on
    FROM task_publication_entries e
    LEFT JOIN task_publications p ON p.id = e.publication_id AND p.project_id = e.project_id
    LEFT JOIN LATERAL (
      SELECT item, ordinality FROM jsonb_array_elements(p.request->'snapshot'->'tasks') WITH ORDINALITY AS d(item, ordinality)
      WHERE item->>'taskId' = e.task_id LIMIT 1
    ) detail ON true
    LEFT JOIN LATERAL (
      SELECT item, ordinality FROM jsonb_array_elements(
        CASE WHEN p.request->'snapshot'->>'schemaVersion' IN ('2', '3') THEN p.request->'snapshot'->'waves' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS w(item, ordinality)
      WHERE item->>'id' = detail.item->>'waveId' LIMIT 1
    ) wave ON true
    WHERE ($1::text IS NULL OR e.project_id = $1) AND e.task_id = ANY($2::text[])`,
    [projectId, ids],
  );
  return new Map(
    result.rows.map((row) => [
      String(row.task_id),
      {
        wave: row.wave_id == null ? null : {
          id: String(row.wave_id), name: String(row.wave_name), position: Number(row.wave_position),
          ...(includeDates && row.starts_on != null ? { startsOn: String(row.starts_on) } : {}),
          ...(includeDates && row.ends_on != null ? { endsOn: String(row.ends_on) } : {}),
        },
        state: row.state as TaskPublicationSummary['state'],
        publicationId: row.publication_id as string | null,
        reviewStatus: row.review_status as TaskPublicationSummary['reviewStatus'],
        reviewEvidenceKind: row.evidence_kind as TaskPublicationSummary['reviewEvidenceKind'],
        snapshotHash: row.snapshot_hash as string | null,
        roadmapPosition: row.roadmap_position == null ? null : Number(row.roadmap_position),
        dependsOnTaskIds: (row.dependencies ?? []) as string[],
      },
    ]),
  );
}

export function listProjectTaskPage(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
  input: TaskPageRequest = {},
): Promise<ProjectTaskPage> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const filters = normalizeTaskPage(input);
    let cursor = decodeTaskCursor(project.id, filters, input.cursor);
    let reset = Boolean(input.cursor && !cursor);
    // The existing tasks SELECT policy supplies the same project/publication read scope as listProjectTasks.
    const closed = "t.status IN ('DONE', 'CANCELLED')";
    const unpublished = "COALESCE(e.state IN ('DRAFT', 'SUBMITTED'), false)";
    const match = `($2::text = '' OR strpos(lower(t.title), lower($2)) > 0 OR strpos(lower(t.id), lower($2)) > 0)
      AND ($3::text = '' OR t.status = $3)
      AND (NOT $4::boolean OR ${CLAIMABLE})`;
    const view = `($5::text = 'all' OR (${closed}) = ($5 = 'closed'))`;
    const from =
      'FROM tasks t LEFT JOIN task_publication_entries e ON e.task_id = t.id WHERE t.project_id = $1';
    const values = [project.id, filters.q, filters.status, filters.available, filters.view];
    // Closed work reads newest first. Open work, and the whole list, keep the order it was written in.
    const newestFirst = filters.view === 'closed';
    const counts = await tx.query(
      `SELECT
      count(*) AS all, count(*) FILTER (WHERE NOT (${closed})) AS open, count(*) FILTER (WHERE ${closed}) AS closed,
      count(*) FILTER (WHERE t.status = 'READY' AND NOT (${unpublished})) AS ready,
      count(*) FILTER (WHERE ${CLAIMABLE}) AS available,
      count(*) FILTER (WHERE t.status IN ('CLAIMED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW') AND NOT (${unpublished})) AS underway,
      count(*) FILTER (WHERE t.status = 'BACKLOG' AND NOT (${unpublished})) AS backlog,
      count(*) FILTER (WHERE NOT (${closed}) AND ${unpublished}) AS unpublished,
      count(*) FILTER (WHERE ${match}) AS filtered_all,
      count(*) FILTER (WHERE ${match} AND NOT (${closed})) AS filtered_open,
      count(*) FILTER (WHERE ${match} AND ${closed}) AS filtered_closed,
      count(*) FILTER (WHERE ${match} AND ${view} AND (t.created_at, t.id COLLATE "C") ${newestFirst ? '>=' : '<='} ($6::bigint, $7::text COLLATE "C")) AS before_anchor,
      count(*) FILTER (WHERE ${match} AND ${view} AND (t.created_at, t.id COLLATE "C") ${newestFirst ? '<=' : '>='} ($6::bigint, $7::text COLLATE "C")) AS after_anchor
      ${from}`,
      [...values, cursor?.createdAt ?? null, cursor?.id ?? null],
    );
    const c = counts.rows[0]!;
    const totals = {
      all: Number(c.all),
      open: Number(c.open),
      closed: Number(c.closed),
      ready: Number(c.ready),
      available: Number(c.available),
      underway: Number(c.underway),
      backlog: Number(c.backlog),
      unpublished: Number(c.unpublished),
    };
    const filteredCounts = {
      all: Number(c.filtered_all),
      open: Number(c.filtered_open),
      closed: Number(c.filtered_closed),
    };
    const total = filteredCounts[filters.view];
    const select = async () => {
      // The page before a cursor is read away from it, then turned round.
      const descending = (cursor?.direction === 'before') !== newestFirst;
      const result = await tx.query(
        `SELECT ${TASK_SUMMARY_COLUMNS}, t.created_at ${from} AND ${match} AND ${view}
        ${cursor ? `AND (t.created_at, t.id COLLATE "C") ${descending ? '<' : '>'} ($6::bigint, $7::text COLLATE "C")` : ''}
        ORDER BY t.created_at ${descending ? 'DESC' : 'ASC'}, t.id COLLATE "C" ${descending ? 'DESC' : 'ASC'}
        LIMIT $${cursor ? 8 : 6}`,
        [...values, ...(cursor ? [cursor.createdAt, cursor.id] : []), filters.pageSize + 1],
      );
      return result.rows.map((row) => ({ ...summaryTask(row), createdAt: asEpoch(row.created_at) }));
    };
    let selected = await select();
    if (!selected.length && total > 0 && cursor) {
      cursor = null;
      reset = true;
      selected = await select();
    }
    const extra = selected.length > filters.pageSize;
    const rows = selected.slice(0, filters.pageSize);
    if (cursor?.direction === 'before') rows.reverse();
    const previous =
      cursor?.direction === 'before' ? extra : Boolean(cursor && Number(c.before_anchor) > 0);
    const next = cursor?.direction === 'before' ? Number(c.after_anchor) > 0 : extra;
    const names = await loadPublicProfiles(
      tx,
      rows.flatMap((task) => (task.claim ? [task.claim.userId] : [])),
    );
    const publications = await pagePublications(
      tx,
      project.id,
      rows.map((task) => task.id),
    );
    return {
      project,
      totals,
      filteredCounts,
      tasks: rows.map((task) => ({
        ...toTaskSummary(task, names.get(task.claim?.userId ?? '')),
        available: task.available,
        ...(publications.has(task.id) ? { publication: publications.get(task.id)! } : {}),
      })),
      page: taskPageNavigation(project.id, filters, rows, total, previous, next, reset),
    };
  });
}

const textList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** The summary input for one row read with TASK_SUMMARY_COLUMNS. */
function summaryTask(row: Record<string, unknown>): Parameters<typeof toTaskSummary>[0] & { available: boolean } {
  return {
    available: row.quest_available === true,
    id: String(row.id),
    projectId: String(row.project_id),
    title: String(row.title),
    status: String(row.status),
    revision: asEpoch(row.revision),
    revisionHash: String(row.revision_hash),
    fields: {
      acceptanceCriteria: textList(row.quest_acceptance_criteria),
      goal: String(row.quest_goal ?? ''),
      requiredCommands: textList(row.quest_required_commands),
      allowedPaths: textList(row.quest_allowed_paths),
    },
    claim: (row.claim ?? null) as Task['claim'],
    modelRequirement: (row.model_requirement ?? null) as Task['modelRequirement'],
    planningRequirements: (row.planning_requirements ?? null) as Exclude<Task['planningRequirements'], undefined>,
    supersession: (row.supersession ?? null) as Exclude<Task['supersession'], undefined>,
  };
}

/**
 * The board's quests: open tasks of every public project, read as an anonymous visitor (the projects
 * and tasks SELECT policies decide what that is: no drafts, no private projects) and filtered in the
 * database before paging, so that none is out of reach.
 *
 * Unclaimed quests come first, and every project shows its first quest before any project shows its
 * second, so one long roadmap cannot fill the front page.
 */
export function searchPublicQuests(ctx: PgContext, query: PublicQuestQuery): Promise<PublicQuestPage> {
  return withActor(ctx.pool, null, async (tx) => {
    const matching = `LEFT JOIN task_publication_entries e ON e.task_id = t.id
       WHERE ${PUBLIC_OPEN}
         AND ($1::text = '' OR strpos(lower(t.title), lower($1)) > 0
           OR strpos(lower(COALESCE(t.fields->>'goal', '')), lower($1)) > 0 OR strpos(lower(p.name), lower($1)) > 0
           OR EXISTS (
             SELECT 1 FROM jsonb_array_elements(
               CASE WHEN jsonb_typeof(t.fields->'requiredCommands') = 'array' THEN t.fields->'requiredCommands' END
             ) command(value)
             WHERE jsonb_typeof(command.value) = 'string' AND strpos(lower(command.value #>> '{}'), lower($1)) > 0)
           OR EXISTS (
             SELECT 1 FROM jsonb_array_elements(
               CASE WHEN jsonb_typeof(t.fields->'allowedPaths') = 'array' THEN t.fields->'allowedPaths' END
             ) path(value)
             WHERE jsonb_typeof(path.value) = 'string' AND strpos(lower(path.value #>> '{}'), lower($1)) > 0))
         AND (NOT $2::boolean OR ${CLAIMABLE})
         AND ($3::text = '' OR p.category = $3)
         AND ($4::text = '' OR EXISTS (SELECT 1 FROM quest_gauntlet_settings s WHERE s.task_id = t.id AND s.size_class = $4))`;
    const values = [query.q, query.available, query.category ?? '', query.size ?? ''];
    const count = await tx.query(`SELECT count(*) AS total FROM tasks t JOIN projects p ON p.id = t.project_id ${matching}`, values);
    const quests = await readPublicQuests(
      tx,
      `${matching}
       ORDER BY ${CLAIMED},
         row_number() OVER (PARTITION BY p.id, ${CLAIMED} ORDER BY t.created_at, t.id COLLATE "C"),
         p.name COLLATE "C", p.id COLLATE "C"
       LIMIT $5 OFFSET $6`,
      [...values, query.limit, query.offset],
    );
    return { total: Number(count.rows[0]!.total), quests };
  });
}

export function getPublicQuestFacets(ctx: PgContext): Promise<PublicQuestFacets> {
  return withActor(ctx.pool, null, async (tx) => {
    const result = await tx.query(
      `SELECT p.category, count(*) AS open FROM tasks t JOIN projects p ON p.id = t.project_id
       WHERE ${PUBLIC_OPEN} GROUP BY p.category`,
    );
    return {
      open: result.rows.reduce((sum, row) => sum + Number(row.open), 0),
      categories: result.rows.map((row) => String(row.category ?? '')).filter(Boolean).sort(),
    };
  });
}

const PUBLIC_OPEN = "p.visibility = 'PUBLIC' AND t.status NOT IN ('DONE', 'CANCELLED')";
const CLAIMED = "(t.claim IS NOT NULL AND t.claim <> 'null'::jsonb)";

/** Reads quests as tickets; `rest` joins, filters and orders them. */
async function readPublicQuests(tx: PoolClient, rest: string, values: unknown[]): Promise<PublicQuest[]> {
  const result = await tx.query(
    `SELECT ${TASK_SUMMARY_COLUMNS},
            p.slug AS quest_project_slug, p.name AS quest_project_name, p.category AS quest_project_category,
            t.fields->'prohibitedPaths' AS quest_prohibited_paths, g.size_class AS quest_size_class
     FROM tasks t JOIN projects p ON p.id = t.project_id
     LEFT JOIN quest_gauntlet_settings g ON g.task_id = t.id
     ${rest}`,
    values,
  );
  const rows = result.rows.map((row) => ({ row, task: summaryTask(row) }));
  const names = await loadPublicProfiles(tx, rows.flatMap(({ task }) => (task.claim ? [task.claim.userId] : [])));
  const publications = await pagePublications(tx, null, rows.map(({ task }) => task.id));
  return rows.map(({ row, task }) => ({
    project: {
      slug: String(row.quest_project_slug),
      name: String(row.quest_project_name),
      category: String(row.quest_project_category),
    },
    task: {
      ...toTaskSummary(task, names.get(task.claim?.userId ?? '')),
      available: task.available,
      ...(publications.has(task.id) ? { publication: publications.get(task.id)! } : {}),
    },
    prohibitedPaths: textList(row.quest_prohibited_paths),
    sizeClass: row.quest_size_class === null ? null : (String(row.quest_size_class) as PublicQuest['sizeClass']),
  }));
}
