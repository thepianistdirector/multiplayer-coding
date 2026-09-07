-- Beta project creation is unlimited for every visibility. Only public beta
-- projects retain the existing forever-free marker; historical rows are untouched.
-- Ending beta requires an operator migration coordinated with the deployment's
-- getProjectPricingPhase(). No request parameter or actor-settable GUC controls it.
CREATE FUNCTION public.project_pricing_phase() RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$ SELECT 'BETA'::text $$;
REVOKE ALL ON FUNCTION public.project_pricing_phase() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.project_pricing_phase() TO app_user, app_service;

CREATE OR REPLACE FUNCTION public.create_project_guarded(
  p_id text, p_organization_id text, p_slug text, p_name text, p_tagline text,
  p_description_markdown text, p_visibility text, p_kind text, p_license_spdx text,
  p_category text, p_actor_id text, p_credit_account_id text, p_channel_ids text[],
  p_audit_id text
) RETURNS SETOF public.projects
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_phase text := public.project_pricing_phase();
  v_max numeric;
  v_used integer;
  v_project public.projects%ROWTYPE;
  v_names text[] := ARRAY['general','current-build','proposals','releases'];
  i integer;
BEGIN
  IF v_phase IS NULL OR v_phase NOT IN ('BETA', 'AFTER_BETA') THEN
    RAISE EXCEPTION 'invalid project pricing phase' USING ERRCODE = '22023';
  END IF;
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR p_visibility NOT IN ('PUBLIC','UNLISTED','PRIVATE')
     OR p_kind NOT IN ('OPEN_SOURCE','COMMUNITY_JAM','PRIVATE_COMMERCIAL')
     OR pg_catalog.array_length(p_channel_ids, 1) IS DISTINCT FROM 4 THEN
    RAISE EXCEPTION 'project creation denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id = p_actor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project creation denied' USING ERRCODE = '42501';
  END IF;
  IF p_organization_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.org_members om
     WHERE om.organization_id = p_organization_id AND om.user_id = p_actor_id
  ) THEN
    RAISE EXCEPTION 'project organization denied' USING ERRCODE = '42501';
  END IF;
  IF v_phase = 'AFTER_BETA' AND p_visibility <> 'PUBLIC' THEN
    v_max := COALESCE(public.user_numeric_entitlement(
      p_actor_id, 'max_owned_active_projects', v_now
    ), 3);
    SELECT pg_catalog.count(*)::integer INTO v_used FROM public.projects p
     WHERE p.owner_user_id = p_actor_id AND p.status = 'ACTIVE' AND p.archived_at IS NULL;
    IF v_used >= v_max THEN
      RAISE EXCEPTION 'owned active project quota exceeded'
        USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
    END IF;
  END IF;
  INSERT INTO public.projects(
    id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
    visibility, kind, status, license_spdx, cover_object_key, category, created_at, archived_at, beta_free
  ) VALUES (
    p_id, p_organization_id, p_actor_id, p_slug, p_name, p_tagline,
    p_description_markdown, p_visibility, p_kind, 'ACTIVE', p_license_spdx,
    NULL, p_category, v_now, NULL, p_visibility = 'PUBLIC' AND v_phase = 'BETA'
  ) RETURNING * INTO v_project;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (p_id, p_actor_id, 'OWNER', false, v_now);
  INSERT INTO public.credit_accounts(id, owner_type, owner_id, balance_micro)
  VALUES (p_credit_account_id, 'project', p_id, 0);
  FOR i IN 1..4 LOOP
    INSERT INTO public.channels(id, project_id, name, topic, kind)
    VALUES (
      p_channel_ids[i], p_id, v_names[i], v_names[i],
      CASE WHEN v_names[i] = 'releases' THEN 'announcement' ELSE 'text' END
    );
  END LOOP;
  INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
  VALUES (p_audit_id, p_actor_id, 'project.create', 'project', p_id, v_now);
  RETURN NEXT v_project;
END
$$;
