-- A pull request branch may name its quest by the start of the quest ID.
-- Returns the one quest of these projects whose ID begins that way, or null when none or several do.
-- The Gauntlet then applies the same visibility rules it applies to a full ID.
CREATE FUNCTION public.gauntlet_quest_id(p_start text, p_project_ids text[]) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(found.id) END
    FROM (SELECT t.id FROM public.tasks t
           WHERE t.project_id = ANY(p_project_ids) AND starts_with(t.id, p_start)
           LIMIT 2) found
$$;
REVOKE ALL ON FUNCTION public.gauntlet_quest_id(text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gauntlet_quest_id(text, text[]) TO app_service;
