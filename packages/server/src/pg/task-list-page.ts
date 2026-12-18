import { GAUNTLET_DEFAULT_SIZE_CLASS } from '@multiplayer/domain';
import type { ProjectTaskPage, TaskPageRequest } from '../task-list-page.js';
import { decodeTaskCursor, normalizeTaskPage, taskPageNavigation } from '../task-list-page.js';
import { toTaskSummary } from '../query-types.js';
import type { TaskPublicationSummary } from '../task-publication-types.js';
import { asEpoch, loadPublicProfiles, loadVisibleProjectBySlug } from './authz.js';
import type { Task } from '../models.js';
import type { PublicQuest, PublicQuestFacets, PublicQuestPage, PublicQuestQuery } from '../public-quests.js';
import { type PgContext, type PoolClient, withActor } from './client.js';
import { CANDIDATE, UNFINISHED, questReadiness } from './quest-readiness.js';

/** Effective prerequisites from the current entry. A missing published target is unfinished. */
export const OPEN_PREREQUISITES = `SELECT dep.id FROM jsonb_array_elements_text(COALESCE(
      (SELECT quest_plan_override(l.content,t.id,e.publication_id,t.supersession)->'dependsOnQuestIds'
       FROM project_quest_plans l WHERE l.project_id=t.project_id AND e.state='PUBLISHED'),
      (SELECT d.item->'dependsOnTaskIds' FROM task_publications tp
       CROSS JOIN LATERAL jsonb_array_elements(tp.request->'snapshot'->'tasks') d(item)
       WHERE tp.id=e.publication_id AND tp.project_id=t.project_id AND d.item->>'taskId'=t.id LIMIT 1),
      '[]'::jsonb)) dep(id)
    LEFT JOIN tasks pt ON pt.id=dep.id AND pt.project_id=t.project_id AND EXISTS (
      SELECT 1 FROM task_publication_entries pe WHERE pe.task_id=pt.id AND pe.project_id=t.project_id
        AND pe.state IN ('PUBLISHED','LEGACY_UNREVIEWED'))
    WHERE ${UNFINISHED}`;

/** Reads tasks t and task_publication_entries e in the same statement. */
export const CLAIMABLE = `(${CANDIDATE} AND NOT EXISTS (${OPEN_PREREQUISITES}))`;

/** The task columns a summary shows (no body, fence detail or planning evidence), read by key from fields. */
const TASK_SUMMARY_COLUMNS = `t.id, t.project_id, t.title, t.status, t.revision, t.revision_hash,
              t.claim, t.model_requirement, t.planning_requirements, t.supersession,
              t.fields->'acceptanceCriteria' AS quest_acceptance_criteria, t.fields->>'goal' AS quest_goal,
              t.fields->'requiredCommands' AS quest_required_commands, t.fields->'allowedPaths' AS quest_allowed_paths`;

/** Detail reads retain saved wave dates. Compact lists continue to return only the wave name and position. */
export async function taskPublicationDetails(tx: PoolClient, projectId: string, taskId: string) {
  return (await pagePublications(tx, projectId, [taskId], true)).get(taskId);
}

/** Read only the placement and provenance of the requested tasks, under the caller's row policies. */
export async function pagePublications(
  tx: PoolClient,
  projectId: string | null,
  ids: string[] | null,
  includeDates = false,
): Promise<Map<string, TaskPublicationSummary>> {
  if (ids?.length === 0 || (ids === null && projectId === null)) return new Map();
  const result = await tx.query(
    `WITH selected AS MATERIALIZED (
      SELECT e.task_id,e.project_id,e.state,e.publication_id,t.revision,
        CASE WHEN e.state='PUBLISHED' THEN quest_plan_override(l.content,t.id,e.publication_id,t.supersession)
          ELSE '{}'::jsonb END AS patch,l.project_id AS modified
      FROM task_publication_entries e JOIN tasks t ON t.id=e.task_id AND t.project_id=e.project_id
      LEFT JOIN project_quest_plans l ON l.project_id=e.project_id
      WHERE ($1::text IS NULL OR e.project_id=$1) AND ($2::text[] IS NULL OR e.task_id=ANY($2))
    ), layouts AS MATERIALIZED (
      SELECT id,current_quest_waves(id) AS waves FROM (
        SELECT DISTINCT modified AS id FROM selected WHERE modified IS NOT NULL
      ) edited
    ), plans AS MATERIALIZED (
      SELECT p.id,p.project_id,p.review->>'status' AS review_status,
        CASE WHEN p.review->>'status' IN ('PASSED','CHANGES_REQUESTED') THEN p.review->'evidence'->>'kind' END AS evidence_kind,
        p.request->>'snapshotHash' AS snapshot_hash,p.request->'snapshot' AS snapshot
      FROM task_publications p WHERE p.id IN (SELECT publication_id FROM selected)
    ), details AS MATERIALIZED (
      SELECT p.id,d.item->>'taskId' AS task_id,d.item->>'revision' AS reviewed_revision,d.ordinality,d.item->'dependsOnTaskIds' AS deps,
        CASE WHEN p.snapshot->>'schemaVersion' IN ('2','3') THEN d.item->>'waveId' END AS wave_id
      FROM plans p CROSS JOIN LATERAL jsonb_array_elements(p.snapshot->'tasks') WITH ORDINALITY d(item,ordinality)
    ), waves AS (
      SELECT p.id,w.item->>'id' AS wave_id,w.item||jsonb_build_object('position',w.ordinality) AS wave
      FROM plans p CROSS JOIN LATERAL jsonb_array_elements(p.snapshot->'waves') WITH ORDINALITY w(item,ordinality)
      WHERE p.snapshot->>'schemaVersion' IN ('2','3')
    )
    SELECT DISTINCT ON (s.task_id) s.task_id,s.state,s.publication_id,
      p.review_status,p.evidence_kind,p.snapshot_hash,d.ordinality AS roadmap_position,
      COALESCE(s.patch->'dependsOnQuestIds',d.deps) AS dependencies,
      CASE WHEN s.patch ? 'dependsOnQuestIds' THEN d.deps END AS reviewed_deps,
      CASE WHEN l.waves IS NOT NULL AND s.state='PUBLISHED'
        THEN l.waves->(CASE WHEN s.patch ? 'waveKey' THEN s.patch->>'waveKey' ELSE quest_wave_key(p.id,d.wave_id) END)
        ELSE w.wave END AS wave,
      d.reviewed_revision IS NOT NULL AND d.reviewed_revision<>s.revision::text AS edited,
      l.waves IS NOT NULL AND s.state='PUBLISHED' AS adjusted
    FROM selected s
    LEFT JOIN plans p ON p.id=s.publication_id AND p.project_id=s.project_id
    LEFT JOIN details d ON d.id=p.id AND d.task_id=s.task_id
    LEFT JOIN waves w ON w.id=p.id AND w.wave_id=d.wave_id
    LEFT JOIN layouts l ON l.id=s.project_id
    ORDER BY s.task_id,d.ordinality`,
    [projectId, ids],
  );
  return new Map(
    result.rows.map((row) => [
      String(row.task_id),
      {
        wave: row.wave == null ? null : {
          id: String(row.wave.id), name: String(row.wave.name), position: Number(row.wave.position),
          ...(row.wave.key ? { key: String(row.wave.key) } : {}),
          ...(includeDates && row.wave.startsOn != null ? { startsOn: String(row.wave.startsOn) } : {}),
          ...(includeDates && row.wave.endsOn != null ? { endsOn: String(row.wave.endsOn) } : {}),
        },
        ...(row.reviewed_deps ? { reviewedDependsOnTaskIds: row.reviewed_deps as string[] } : {}),
        ...(row.adjusted ? { planAdjusted: true, editedAfterReview: row.edited === true } : {}),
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
        `SELECT ${TASK_SUMMARY_COLUMNS}, ${CLAIMABLE} AS quest_available, t.created_at ${from} AND ${match} AND ${view}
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
    // Count and page the same set in one statement. Keep the wide ticket columns
    // out of the ranking step. A left join preserves the count beyond the last page.
    const result = await tx.query(
      `WITH ${questReadiness('board')}, matches AS MATERIALIZED (
       SELECT t.id, t.project_id, t.created_at, p.name, ${CLAIMED} AS held, r.id IS NOT NULL AS quest_available
       FROM tasks t JOIN projects p ON p.id=t.project_id
       LEFT JOIN eligible r ON r.id=t.id AND r.project_id=t.project_id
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
         AND (NOT $2::boolean OR r.id IS NOT NULL)
         AND ($3::text = '' OR p.category = $3)
         AND ($4::text = '' OR ${questSizeClass('(SELECT s.size_class FROM quest_gauntlet_settings s WHERE s.task_id = t.id)')} = $4)
     ), page AS (
       SELECT *, row_number() OVER (PARTITION BY project_id,held ORDER BY created_at,id COLLATE "C") AS place
       FROM matches
       ORDER BY held,place,name COLLATE "C",project_id COLLATE "C"
       LIMIT $5 OFFSET $6
     )
     SELECT totals.total, ${TASK_SUMMARY_COLUMNS}, page.quest_available,
            p.slug AS quest_project_slug, p.name AS quest_project_name, p.category AS quest_project_category,
            t.fields->'prohibitedPaths' AS quest_prohibited_paths, ${questSizeClass('g.size_class')} AS quest_size_class
     FROM (SELECT count(*) AS total FROM matches) totals
     LEFT JOIN page ON true
     LEFT JOIN tasks t ON t.id=page.id AND t.project_id=page.project_id
     LEFT JOIN projects p ON p.id=page.project_id
     LEFT JOIN quest_gauntlet_settings g ON g.task_id=t.id
     ORDER BY page.held,page.place,page.name COLLATE "C",page.project_id COLLATE "C"`,
      [query.q, query.available, query.category ?? '', query.size ?? '', query.limit, query.offset, GAUNTLET_DEFAULT_SIZE_CLASS],
    );
    const total = Number(result.rows[0]!.total);
    if (result.rows[0]!.id == null) return { total, quests: [] };
    return { total, quests: await publicQuestRows(tx, result.rows) };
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
/**
 * A quest's size class as its page states it: the saved one, or the Gauntlet's default ($7) when no
 * rules are saved. The filter and the card read it here, so a quest is in exactly one size.
 */
const questSizeClass = (saved: string) => `COALESCE(${saved}, $7::text)`;
const CLAIMED = "(t.claim IS NOT NULL AND t.claim <> 'null'::jsonb)";

async function publicQuestRows(tx: PoolClient, records: Record<string, unknown>[]): Promise<PublicQuest[]> {
  const rows = records.map((row) => ({ row, task: summaryTask(row) }));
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
    sizeClass: String(row.quest_size_class) as PublicQuest['sizeClass'],
  }));
}
