-- Change an existing project's free-text category (#162). Creation already takes a category; this is the edit
-- path. Same callers, lock and visibility as update_project_identity_guarded (0073): project OWNER/ADMIN or
-- ORG_OWNER/ORG_ADMIN of the owning organization, no platform-admin path, and a project the caller cannot see
-- answers like a missing one. p_expected is any saved text compared exactly; p_content follows 0073's text rules
-- with a 100 code point limit. A stale p_expected conflicts even when p_content already won.
CREATE FUNCTION public.update_project_category_guarded(
  p_project_id text, p_expected text, p_content text
) RETURNS SETOF public.projects
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects;
  v_actor text := public.current_app_user();
  v_project_role text;
  v_org_role text;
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

  IF p_expected IS NULL OR p_content IS NULL THEN
    RAISE EXCEPTION 'Expected and new category are required' USING ERRCODE = '22023';
  END IF;
  -- One line; at least one character outside ASCII space, tab, the Unicode space separators (Zs)
  -- and the invisible format characters (soft hyphen, zero-width spaces and joiners, word joiner, BOM).
  IF p_content ~ '[\r\n\u0085\u2028\u2029]' OR p_content !~ '[^ \t\u00a0\u00ad\u1680\u180e\u2000-\u200f\u202f\u205f-\u2064\u3000\ufeff]' THEN
    RAISE EXCEPTION 'Invalid project category' USING ERRCODE = '22023';
  END IF;
  IF p_content ~ '[\u0001-\u001f\u007f-\u009f]' THEN
    RAISE EXCEPTION 'Project category holds a control character' USING ERRCODE = '22023';
  END IF;
  IF char_length(p_content) > 100 THEN
    RAISE EXCEPTION 'Project category is too long' USING ERRCODE = '22001';
  END IF;

  IF v_project.category IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'Project category changed; reload before saving' USING ERRCODE = 'P0002';
  END IF;
  IF v_project.category = p_content THEN
    RETURN NEXT v_project;
    RETURN;
  END IF;
  RETURN QUERY UPDATE public.projects SET category = p_content WHERE id = v_project.id RETURNING *;
END;
$$;
REVOKE ALL ON FUNCTION public.update_project_category_guarded(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_project_category_guarded(text, text, text) TO app_user;
