-- Record v1: merged pull requests that earned a quest's public record. A row is written only by the
-- service path that judged a verified webhook, from GitHub's own facts: this App's run on the merged
-- commit completed with success before the merge. Rows are append-only.
CREATE TABLE public.quest_records (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  task_id text NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = 'github'),
  provider_repository_id text NOT NULL CHECK (char_length(provider_repository_id) BETWEEN 1 AND 200),
  pull_number integer NOT NULL CHECK (pull_number > 0),
  html_url text NOT NULL CHECK (html_url ~ '^https://' AND char_length(html_url) <= 500),
  merged_sha text NOT NULL CHECK (merged_sha ~ '^[0-9a-f]{40}$'),
  merged_at bigint NOT NULL,
  recorded_at bigint NOT NULL,
  UNIQUE (provider, provider_repository_id, pull_number)
);
CREATE INDEX quest_records_user_idx ON public.quest_records(user_id, recorded_at DESC);

ALTER TABLE public.quest_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quest_records FORCE ROW LEVEL SECURITY;
-- Only the verdict path reads and inserts rows directly; nobody updates or deletes them.
CREATE POLICY quest_records_service_read ON public.quest_records FOR SELECT TO app_service USING (true);
CREATE POLICY quest_records_service_insert ON public.quest_records FOR INSERT TO app_service
  WITH CHECK (public.gauntlet_task_in_project(project_id, task_id));
GRANT SELECT, INSERT ON public.quest_records TO app_service;

-- What any viewer of a public profile sees, signed in or not: rows of currently PUBLIC projects whose
-- quest is currently PUBLISHED through review and not superseded. Counts come from the same rows.
CREATE FUNCTION public.public_quest_records(p_username text)
RETURNS TABLE (
  task_id text,
  quest_title text,
  project_slug text,
  project_name text,
  pull_number integer,
  html_url text,
  merged_at bigint,
  recorded_at bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT r.task_id, t.title, p.slug, p.name, r.pull_number, r.html_url, r.merged_at, r.recorded_at
  FROM public.quest_records r
  JOIN public.users u ON u.id = r.user_id
  JOIN public.tasks t ON t.id = r.task_id AND t.project_id = r.project_id
  JOIN public.projects p ON p.id = r.project_id
  WHERE u.username = p_username
    AND p.visibility = 'PUBLIC'
    AND (t.supersession IS NULL OR t.supersession = 'null'::jsonb)
    AND EXISTS (SELECT 1 FROM public.task_publication_entries e
                WHERE e.task_id = t.id AND e.project_id = p.id AND e.state = 'PUBLISHED')
  ORDER BY r.recorded_at DESC, r.id
  LIMIT 50
$$;
REVOKE ALL ON FUNCTION public.public_quest_records(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_quest_records(text) TO app_user;
