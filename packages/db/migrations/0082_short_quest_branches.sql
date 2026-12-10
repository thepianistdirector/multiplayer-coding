-- A pull request branch may name its quest by the start of the quest ID.
-- Returns the one published quest of these public projects whose ID begins that way, or null when none or
-- several do. A quest GitHub readers may not see is never returned: its full ID would appear in the check.
CREATE FUNCTION public.gauntlet_quest_id(p_start text, p_project_ids text[]) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(found.id) END
    FROM (SELECT t.id
            FROM public.tasks t JOIN public.projects p ON p.id = t.project_id
           WHERE t.project_id = ANY(p_project_ids) AND starts_with(t.id, p_start)
             AND p.visibility = 'PUBLIC'
             AND COALESCE((SELECT e.state FROM public.task_publication_entries e WHERE e.task_id = t.id), 'LEGACY_UNREVIEWED')
                 IN ('PUBLISHED', 'LEGACY_UNREVIEWED')
           LIMIT 2) found
$$;
REVOKE ALL ON FUNCTION public.gauntlet_quest_id(text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gauntlet_quest_id(text, text[]) TO app_service;
