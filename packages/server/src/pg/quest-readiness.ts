export const CANDIDATE = `t.status IN ('BACKLOG', 'READY') AND (t.claim IS NULL OR t.claim = 'null'::jsonb)
  AND e.state IN ('PUBLISHED', 'LEGACY_UNREVIEWED')`;
export const UNFINISHED = `pt.status IS DISTINCT FROM 'DONE' AND pt.status IS DISTINCT FROM 'CANCELLED'`;

/** The same actual provider-pass binding as published-plan reads. */
export const publishedProgressPredicate = `p.status = 'PUBLISHED' AND p.published_at IS NOT NULL
  AND p.review->>'status' = 'PASSED' AND p.review->'evidence'->>'kind' IN ('provider', 'maintainer_agent')
  AND p.review->>'scope' = 'TEXTUAL_PREPUBLICATION_REVIEW'
  AND p.review->>'requestId' = p.request->>'requestId'
  AND p.review->>'snapshotHash' = p.request->>'snapshotHash'
  AND p.request->'snapshot'->>'projectId' = p.project_id`;

/**
 * Expand each visible snapshot once, then use the same eligible IDs for discovery
 * and the quest board. Materialize both waiting and eligible sets to avoid expanding
 * each candidate's dependencies per output row when planner estimates are low.
 */
export function questReadiness(scope: 'board' | 'cards') {
  const projects = scope === 'board'
    ? "IN (SELECT id FROM projects WHERE visibility='PUBLIC')"
    : '=ANY($1::text[])';
  return `work AS MATERIALIZED (
      SELECT t.id, t.project_id, t.status, t.supersession, e.state, e.publication_id,
             CASE WHEN e.state='PUBLISHED' AND l.project_id IS NOT NULL
               THEN quest_plan_override(l.content,t.id,e.publication_id,t.supersession) ELSE '{}'::jsonb END AS patch,
             (${CANDIDATE}) AS candidate
        FROM tasks t JOIN task_publication_entries e ON e.task_id=t.id AND e.project_id=t.project_id
        LEFT JOIN project_quest_plans l ON l.project_id=t.project_id
       WHERE t.project_id ${projects} AND e.state IN ('PUBLISHED','LEGACY_UNREVIEWED')
    ), plans AS MATERIALIZED (
      SELECT p.id, p.project_id, p.request->'snapshot'->'tasks' AS items,
             ${scope === 'board' ? 'false' : "p.request->'snapshot'->>'schemaVersion' IN ('2','3')"} AS has_waves,
             (${scope === 'board' ? 'false' : publishedProgressPredicate}) AS reviewed
        FROM task_publications p
       WHERE p.id IN (SELECT publication_id FROM work) AND p.project_id ${projects}
    ), frozen AS MATERIALIZED (
      SELECT p.id AS publication_id, p.project_id, d.item->>'taskId' AS task_id, d.ordinality,
             d.item->'dependsOnTaskIds' AS dependencies,
             CASE WHEN p.has_waves THEN d.item->>'waveId' END AS wave_id,
             p.reviewed
        FROM plans p
        CROSS JOIN LATERAL jsonb_array_elements(p.items) WITH ORDINALITY d(item,ordinality)
    ), effective AS MATERIALIZED (
      SELECT DISTINCT ON (t.id) t.id,t.project_id,t.status,t.supersession,t.candidate,
        t.state='PUBLISHED' AND (t.publication_id IS NULL OR f.reviewed) AS counted,
        CASE WHEN t.patch ? 'waveKey' THEN t.patch->>'waveKey'
             ELSE quest_wave_key(t.publication_id,f.wave_id) END AS wave_id,
        COALESCE(t.patch->'dependsOnQuestIds',f.dependencies,'[]'::jsonb) AS dependencies
      FROM work t LEFT JOIN frozen f ON f.publication_id=t.publication_id AND f.task_id=t.id AND f.project_id=t.project_id
      ORDER BY t.id,f.ordinality
    ), waiting AS MATERIALIZED (
      SELECT r.id FROM effective r
        CROSS JOIN LATERAL jsonb_array_elements_text(r.dependencies) dep(id)
        LEFT JOIN work pt ON pt.id=dep.id AND pt.project_id=r.project_id
       WHERE r.candidate AND ${UNFINISHED}
    ), eligible AS MATERIALIZED (
      SELECT t.id,t.project_id FROM effective t
       WHERE t.candidate AND NOT EXISTS (SELECT 1 FROM waiting w WHERE w.id=t.id)
    )`;
}
