-- Gauntlet v0: the automatic pre-review gate for pull requests that name a quest.
-- GitHub stays authoritative for pull requests and checks; these rows are Tanduna's
-- verdict and the delivery state of the one check run it writes back.

-- Per-quest rule overrides. Not part of the hashed task revision: changing the
-- review budget does not change what a contributor is asked to build.
CREATE TABLE public.quest_gauntlet_settings (
  task_id text PRIMARY KEY REFERENCES public.tasks(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  size_class text NOT NULL CHECK (size_class IN ('S','M','L')),
  max_changed_lines integer CHECK (max_changed_lines IS NULL OR max_changed_lines BETWEEN 1 AND 20000),
  updated_by text NOT NULL REFERENCES public.users(id),
  updated_at bigint NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991)
);
CREATE INDEX quest_gauntlet_settings_project_idx ON public.quest_gauntlet_settings(project_id);

CREATE TABLE public.gauntlet_pulls (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200 AND id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$'),
  provider text NOT NULL CHECK (provider = 'github'),
  provider_repository_id text NOT NULL CHECK (char_length(provider_repository_id) BETWEEN 1 AND 200),
  pull_number integer NOT NULL CHECK (pull_number > 0),
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  connection_id text NOT NULL REFERENCES public.repositories(id) ON DELETE CASCADE,
  task_id text REFERENCES public.tasks(id) ON DELETE SET NULL,
  linked_task_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(linked_task_ids) <= 10),
  title text NOT NULL CHECK (char_length(title) <= 300),
  html_url text NOT NULL CHECK (html_url = '' OR html_url ~ '^https://'),
  pull_state text NOT NULL CHECK (pull_state IN ('open','closed','merged')),
  draft boolean NOT NULL,
  head_sha text NOT NULL CHECK (head_sha ~ '^[0-9a-f]{40}$'),
  author_login text,
  author_provider_user_id text,
  status text CHECK (status IN ('PASSED','BOUNCED','PENDING')),
  checks jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(checks) = 'array'),
  changed_lines integer CHECK (changed_lines IS NULL OR changed_lines >= 0),
  budget integer CHECK (budget IS NULL OR budget > 0),
  evaluated_sha text CHECK (evaluated_sha IS NULL OR evaluated_sha ~ '^[0-9a-f]{40}$'),
  requested_at bigint NOT NULL,
  evaluated_at bigint,
  evaluation_error text CHECK (evaluation_error IS NULL OR char_length(evaluation_error) <= 500),
  check_run_id text,
  check_run_sha text CHECK (check_run_sha IS NULL OR check_run_sha ~ '^[0-9a-f]{40}$'),
  publish_state text NOT NULL CHECK (publish_state IN ('NONE','PENDING','PUBLISHED','FAILED')),
  publish_error text CHECK (publish_error IS NULL OR char_length(publish_error) <= 500),
  published_at bigint,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  CONSTRAINT gauntlet_pulls_verdict_check CHECK ((status IS NULL) = (evaluated_at IS NULL)),
  CONSTRAINT gauntlet_pulls_published_check CHECK (publish_state <> 'PUBLISHED' OR (check_run_id IS NOT NULL AND check_run_sha IS NOT NULL AND published_at IS NOT NULL)),
  UNIQUE (provider, provider_repository_id, pull_number)
);
CREATE INDEX gauntlet_pulls_task_idx ON public.gauntlet_pulls(task_id, updated_at DESC) WHERE task_id IS NOT NULL;
CREATE INDEX gauntlet_pulls_project_idx ON public.gauntlet_pulls(project_id);
CREATE INDEX gauntlet_pulls_connection_idx ON public.gauntlet_pulls(connection_id);
CREATE INDEX gauntlet_pulls_head_idx ON public.gauntlet_pulls(provider, provider_repository_id, head_sha);
CREATE INDEX gauntlet_pulls_unfinished_idx ON public.gauntlet_pulls(updated_at)
  WHERE pull_state = 'open' AND (evaluated_at IS NULL OR evaluated_at < requested_at OR publish_state IN ('PENDING','FAILED'));

-- A verdict or rule is readable exactly when its quest is: the project is readable
-- and the quest is published, or the reader can manage the project's quests.
-- Rows not tied to a quest (an unknown or foreign quest id) are for managers only.
CREATE FUNCTION public.gauntlet_quest_readable(p_project_id text, p_task_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT public.can_read_project_content(p_project_id) AND (
    public.can_manage_task_publication(p_project_id)
    OR (p_task_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.task_publication_entries e
      WHERE e.task_id = p_task_id AND e.project_id = p_project_id AND e.state IN ('LEGACY_UNREVIEWED','PUBLISHED'))))
$$;
REVOKE ALL ON FUNCTION public.gauntlet_quest_readable(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gauntlet_quest_readable(text,text) TO app_user;

CREATE FUNCTION public.gauntlet_task_in_project(p_project_id text, p_task_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$ SELECT EXISTS (SELECT 1 FROM public.tasks WHERE id = p_task_id AND project_id = p_project_id) $$;
REVOKE ALL ON FUNCTION public.gauntlet_task_in_project(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gauntlet_task_in_project(text,text) TO app_user, app_service;

-- The service path that judges a verified webhook reads only what the verdict
-- needs, through these definers, instead of broad table grants.
CREATE FUNCTION public.gauntlet_repository_connections(p_provider_repository_id text) RETURNS SETOF public.repositories
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT * FROM public.repositories
  WHERE provider = 'github' AND provider_repository_id = p_provider_repository_id
  ORDER BY created_at, id
$$;
REVOKE ALL ON FUNCTION public.gauntlet_repository_connections(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gauntlet_repository_connections(text) TO app_service;

CREATE FUNCTION public.gauntlet_quest_context(p_task_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'taskId', t.id,
    'projectId', t.project_id,
    'projectSlug', p.slug,
    'projectVisibility', p.visibility,
    'repositoryId', t.fields->>'repositoryId',
    'allowedPaths', COALESCE(t.fields->'allowedPaths', '[]'::jsonb),
    'prohibitedPaths', COALESCE(t.fields->'prohibitedPaths', '[]'::jsonb),
    'status', t.status,
    'superseded', t.supersession IS NOT NULL AND t.supersession <> 'null'::jsonb,
    'publicationState', COALESCE((SELECT e.state FROM public.task_publication_entries e WHERE e.task_id = t.id), 'LEGACY_UNREVIEWED'),
    'settings', (SELECT jsonb_build_object('sizeClass', s.size_class, 'maxChangedLines', s.max_changed_lines)
                 FROM public.quest_gauntlet_settings s WHERE s.task_id = t.id),
    'claimUserId', t.claim->>'userId',
    'holderName', (SELECT u.display_name FROM public.users u WHERE u.id = t.claim->>'userId'),
    'holderProviderUserId', (SELECT i.provider_user_id FROM public.source_control_identities i
                             WHERE i.user_id = t.claim->>'userId' AND i.provider = 'github'))
  FROM public.tasks t JOIN public.projects p ON p.id = t.project_id
  WHERE t.id = p_task_id
$$;
REVOKE ALL ON FUNCTION public.gauntlet_quest_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gauntlet_quest_context(text) TO app_service;

ALTER TABLE public.quest_gauntlet_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quest_gauntlet_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY quest_gauntlet_settings_read ON public.quest_gauntlet_settings FOR SELECT TO app_user
  USING (public.gauntlet_quest_readable(project_id, task_id));
CREATE POLICY quest_gauntlet_settings_insert ON public.quest_gauntlet_settings FOR INSERT TO app_user
  WITH CHECK (public.can_manage_task_publication(project_id) AND public.gauntlet_task_in_project(project_id, task_id) AND updated_by = public.current_app_user());
CREATE POLICY quest_gauntlet_settings_update ON public.quest_gauntlet_settings FOR UPDATE TO app_user
  USING (public.can_manage_task_publication(project_id))
  WITH CHECK (public.can_manage_task_publication(project_id) AND public.gauntlet_task_in_project(project_id, task_id) AND updated_by = public.current_app_user());
CREATE POLICY quest_gauntlet_settings_delete ON public.quest_gauntlet_settings FOR DELETE TO app_user
  USING (public.can_manage_task_publication(project_id));
CREATE POLICY quest_gauntlet_settings_service ON public.quest_gauntlet_settings FOR SELECT TO app_service USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quest_gauntlet_settings TO app_user;
GRANT SELECT ON public.quest_gauntlet_settings TO app_service;

-- Verdicts are written only by the service path that verified the webhook.
ALTER TABLE public.gauntlet_pulls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gauntlet_pulls FORCE ROW LEVEL SECURITY;
CREATE POLICY gauntlet_pulls_read ON public.gauntlet_pulls FOR SELECT TO app_user
  USING (public.gauntlet_quest_readable(project_id, task_id));
CREATE POLICY gauntlet_pulls_service ON public.gauntlet_pulls FOR ALL TO app_service
  USING (true)
  WITH CHECK (task_id IS NULL OR public.gauntlet_task_in_project(project_id, task_id));
-- Provider error text, connection and author ids stay server-side.
GRANT SELECT (id, provider, provider_repository_id, pull_number, project_id, task_id, title, html_url, pull_state, draft, head_sha,
  author_login, status, checks, changed_lines, budget, evaluated_sha, requested_at, evaluated_at, publish_state, published_at, created_at, updated_at)
  ON public.gauntlet_pulls TO app_user;
GRANT SELECT, INSERT, UPDATE ON public.gauntlet_pulls TO app_service;
