-- Repository-first project creation: connection intent is closed and pre-project
-- repository candidates are actor-scoped, expiring, and usable exactly once.

ALTER TABLE public.github_connection_states
  ADD COLUMN purpose text;

UPDATE public.github_connection_states
SET purpose = CASE
  WHEN project_id IS NULL THEN 'identity'
  ELSE 'project_connection'
END
WHERE purpose IS NULL;

-- R24 still inserts the legacy column list during rollout or a bounded web rollback.
-- Derive only omitted intent; explicit R25 intent remains subject to the checks below.
CREATE FUNCTION public.fill_legacy_github_connection_purpose() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.purpose IS NULL THEN
    NEW.purpose := CASE WHEN NEW.project_id IS NULL THEN 'identity' ELSE 'project_connection' END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fill_legacy_github_connection_purpose() FROM PUBLIC;
CREATE TRIGGER github_connection_states_legacy_purpose
  BEFORE INSERT ON public.github_connection_states
  FOR EACH ROW EXECUTE FUNCTION public.fill_legacy_github_connection_purpose();

ALTER TABLE public.github_connection_states
  ALTER COLUMN purpose SET NOT NULL,
  ADD CONSTRAINT github_connection_states_purpose_check
    CHECK (purpose IN ('identity', 'project_creation', 'project_connection')),
  ADD CONSTRAINT github_connection_states_purpose_project_check
    CHECK (
      (purpose = 'project_connection' AND project_id IS NOT NULL)
      OR (purpose IN ('identity', 'project_creation') AND project_id IS NULL)
    );

ALTER TABLE public.github_repository_candidates
  ALTER COLUMN project_id DROP NOT NULL,
  ADD COLUMN visibility text,
  ADD COLUMN created_project_id text REFERENCES public.projects (id) ON DELETE CASCADE,
  ADD COLUMN creation_input jsonb;

UPDATE public.github_repository_candidates
SET visibility = 'PUBLIC'
WHERE visibility IS NULL;

ALTER TABLE public.github_repository_candidates
  ALTER COLUMN visibility SET NOT NULL,
  -- Legacy callbacks enumerate public repositories only; explicit R25 values win.
  ALTER COLUMN visibility SET DEFAULT 'PUBLIC',
  ADD CONSTRAINT github_repository_candidates_visibility_check
    CHECK (visibility IN ('PUBLIC', 'PRIVATE')),
  ADD CONSTRAINT github_repository_candidates_creation_result_check
    CHECK (
      (created_project_id IS NULL AND creation_input IS NULL)
      OR (created_project_id IS NOT NULL AND creation_input IS NOT NULL AND project_id IS NULL)
    );

ALTER TABLE public.repositories
  ADD CONSTRAINT repositories_github_visibility_check
    CHECK (provider IS DISTINCT FROM 'github' OR (visibility IN ('PUBLIC', 'PRIVATE')) IS TRUE);

CREATE INDEX github_repository_candidates_actor_staged_idx
  ON public.github_repository_candidates (user_id, expires_at, full_name)
  WHERE project_id IS NULL;

-- Repository writes and reads stay bounded to the actor/project; app_service
-- does not gain general users, membership, or repository table access.
CREATE FUNCTION public.lookup_repository_connection_guarded(p_project_id text)
RETURNS SETOF public.repositories
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT r.* FROM public.repositories r
  WHERE r.project_id = p_project_id AND r.provider = 'github'
    AND public.can_view_project(p_project_id);
$$;
REVOKE ALL ON FUNCTION public.lookup_repository_connection_guarded(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_repository_connection_guarded(text) TO app_user, app_service;

CREATE FUNCTION public.save_repository_connection_guarded(
  p_id text,
  p_project_id text,
  p_name text,
  p_repository_id text,
  p_installation_id bigint,
  p_node_id text,
  p_owner_id text,
  p_owner_node_id text,
  p_owner_login text,
  p_full_name text,
  p_html_url text,
  p_default_branch text,
  p_visibility text,
  p_license_key text,
  p_license_name text,
  p_license_spdx text,
  p_license_html_url text,
  p_license_path text,
  p_actor_id text,
  p_created_at bigint,
  p_refreshed_at bigint
) RETURNS SETOF public.repositories
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_project public.projects%ROWTYPE;
BEGIN
  IF session_user <> 'app_service' OR NULLIF(pg_catalog.btrim(p_actor_id), '') IS NULL
    OR p_actor_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'Repository connection denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND OR (
    v_project.owner_user_id = p_actor_id
    OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = p_project_id
      AND pm.user_id = p_actor_id AND pm.role IN ('OWNER', 'ADMIN', 'MAINTAINER'))
    OR EXISTS (SELECT 1 FROM public.org_members om WHERE om.organization_id = v_project.organization_id
      AND om.user_id = p_actor_id AND om.role IN ('ORG_OWNER', 'ORG_ADMIN'))
  ) IS NOT TRUE OR public.can_view_project(p_project_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Repository connection denied' USING ERRCODE = '42501';
  END IF;
  IF (p_visibility IN ('PUBLIC', 'PRIVATE')) IS NOT TRUE OR
    (v_project.visibility = 'PUBLIC' AND p_visibility <> 'PUBLIC') THEN
    RAISE EXCEPTION 'Public projects require a public GitHub repository' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
INSERT INTO public.repositories (
       id, project_id, name, external_id, provider, installation_id,
       provider_repository_id, repository_node_id, owner_provider_id, owner_node_id,
       owner_login, full_name, html_url, default_branch, visibility, license_key,
       license_name, license_spdx, license_html_url, license_path, connected_by_user_id,
       created_at, refreshed_at
     ) VALUES (
       p_id, p_project_id, p_name, p_repository_id, 'github', p_installation_id, p_repository_id, p_node_id, p_owner_id, p_owner_node_id, p_owner_login, p_full_name, p_html_url,
       p_default_branch, p_visibility, p_license_key, p_license_name, p_license_spdx, p_license_html_url, p_license_path, p_actor_id, p_created_at, p_refreshed_at
     )
     ON CONFLICT (project_id) WHERE provider IS NOT NULL DO UPDATE SET
       name = EXCLUDED.name,
       external_id = EXCLUDED.external_id,
       provider = EXCLUDED.provider,
       installation_id = EXCLUDED.installation_id,
       provider_repository_id = EXCLUDED.provider_repository_id,
       repository_node_id = EXCLUDED.repository_node_id,
       owner_provider_id = EXCLUDED.owner_provider_id,
       owner_node_id = EXCLUDED.owner_node_id,
       owner_login = EXCLUDED.owner_login,
       full_name = EXCLUDED.full_name,
       html_url = EXCLUDED.html_url,
       default_branch = EXCLUDED.default_branch,
       visibility = EXCLUDED.visibility,
       license_key = EXCLUDED.license_key,
       license_name = EXCLUDED.license_name,
       license_spdx = EXCLUDED.license_spdx,
       license_html_url = EXCLUDED.license_html_url,
       license_path = EXCLUDED.license_path,
       connected_by_user_id = EXCLUDED.connected_by_user_id,
       refreshed_at = EXCLUDED.refreshed_at
     RETURNING *;
END;
$$;
REVOKE ALL ON FUNCTION public.save_repository_connection_guarded(text, text, text, text, bigint, text, text, text, text, text, text, text, text, text, text, text, text, text, text, bigint, bigint) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.save_repository_connection_guarded(text, text, text, text, bigint, text, text, text, text, text, text, text, text, text, text, text, text, text, text, bigint, bigint) TO app_service;
