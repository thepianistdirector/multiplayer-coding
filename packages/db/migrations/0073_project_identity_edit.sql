-- Edit a project's name and tagline (#158). Only these two columns change; slug, visibility and every other field
-- stay as they are. Same callers as campaign authoring (0039): project OWNER/ADMIN or ORG_OWNER/ORG_ADMIN of the
-- owning organization, with no platform-admin path. A project the caller cannot see answers like a missing one.
-- The shared parser (packages/server/src/project-identity.ts) refuses unstorable text before this runs; the checks
-- here repeat the content rules so a direct app_user call cannot store what the app would refuse.
CREATE FUNCTION public.update_project_identity_guarded(
  p_project_id text, p_expected jsonb, p_content jsonb
) RETURNS SETOF public.projects
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects;
  v_actor text := public.current_app_user();
  v_project_role text;
  v_org_role text;
  v_snapshot jsonb;
  v_field text;
  v_text text;
  v_max integer;
BEGIN
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id AND public.can_view_project(id) FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT role INTO v_project_role FROM public.project_members
   WHERE project_id = v_project.id AND user_id = v_actor FOR SHARE;
  IF v_project.organization_id IS NOT NULL THEN
    SELECT role INTO v_org_role FROM public.org_members
     WHERE organization_id = v_project.organization_id AND user_id = v_actor FOR SHARE;
  END IF;
  IF NOT (COALESCE(v_project_role IN ('OWNER', 'ADMIN'), false)
       OR COALESCE(v_org_role IN ('ORG_OWNER', 'ORG_ADMIN'), false)) THEN
    RAISE EXCEPTION 'Project configure capability is required' USING ERRCODE = '42501';
  END IF;

  FOREACH v_snapshot IN ARRAY ARRAY[p_expected, p_content] LOOP
    IF v_snapshot IS NULL OR jsonb_typeof(v_snapshot) <> 'object'
       OR NOT (v_snapshot ?& ARRAY['name', 'tagline'])
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_snapshot) AS field(key) WHERE key NOT IN ('name', 'tagline'))
       OR jsonb_typeof(v_snapshot->'name') <> 'string' OR jsonb_typeof(v_snapshot->'tagline') <> 'string' THEN
      RAISE EXCEPTION 'Project identity must be an object with name and tagline' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  FOREACH v_field IN ARRAY ARRAY['name', 'tagline'] LOOP
    v_text := p_content->>v_field;
    -- One line; at least one character outside ASCII space, tab, the Unicode space separators (Zs)
    -- and the invisible format characters (soft hyphen, zero-width spaces and joiners, word joiner, BOM).
    IF v_text ~ '[\r\n\u0085\u2028\u2029]' OR v_text !~ '[^ \t\u00a0\u00ad\u1680\u180e\u2000-\u200f\u202f\u205f-\u2064\u3000\ufeff]' THEN
      RAISE EXCEPTION 'Invalid project %', v_field USING ERRCODE = '22023';
    END IF;
    v_max := CASE v_field WHEN 'name' THEN 200 ELSE 500 END;
    IF char_length(v_text) > v_max THEN
      RAISE EXCEPTION 'Project % is too long', v_field USING ERRCODE = '22001';
    END IF;
  END LOOP;

  IF jsonb_build_object('name', v_project.name, 'tagline', v_project.tagline) IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'Project details changed; reload before saving' USING ERRCODE = 'P0002';
  END IF;
  RETURN QUERY UPDATE public.projects SET name = p_content->>'name', tagline = p_content->>'tagline'
   WHERE id = v_project.id RETURNING *;
END;
$$;
REVOKE ALL ON FUNCTION public.update_project_identity_guarded(text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_project_identity_guarded(text, jsonb, jsonb) TO app_user;
