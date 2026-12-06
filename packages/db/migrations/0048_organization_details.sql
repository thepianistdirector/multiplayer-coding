-- Additive metadata; old names, identity, ownership and billing links are untouched.
ALTER TABLE public.organizations ADD COLUMN description text NOT NULL DEFAULT '';
ALTER TABLE public.organizations ADD COLUMN website_url text;

-- Organization writes remain behind the existing actor-bound guarded authority.
-- No direct table UPDATE grant is restored. The only editable columns are below.
CREATE FUNCTION public.update_organization_details_guarded(
  p_slug text, p_patch jsonb, p_expected jsonb DEFAULT NULL
) RETURNS SETOF public.organizations
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_actor text := public.current_app_user();
  v_key text;
  v_current jsonb;
  v_url text;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_actor) THEN
    RAISE EXCEPTION 'organization edit denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_org FROM public.organizations WHERE slug = p_slug FOR UPDATE;
  IF NOT FOUND OR NOT public.can_view_organization(v_org.id) THEN
    RAISE EXCEPTION 'organization not found' USING ERRCODE = 'P0002';
  END IF;
  -- Retain owner membership until this transaction finishes its scoped write.
  PERFORM 1 FROM public.org_members WHERE organization_id = v_org.id
    AND user_id = v_actor AND role = 'ORG_OWNER' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization owner required' USING ERRCODE = '42501';
  END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) IS DISTINCT FROM 'object'
     OR (p_patch - ARRAY['name','description','websiteUrl']) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'invalid metadata fields' USING ERRCODE = '22023';
  END IF;
  IF p_patch ? 'name' AND (jsonb_typeof(p_patch->'name') IS DISTINCT FROM 'string'
     OR length(p_patch->>'name') > 100 OR btrim(p_patch->>'name') = '') THEN
    RAISE EXCEPTION 'invalid name' USING ERRCODE = '22023';
  END IF;
  IF p_patch ? 'description' AND (jsonb_typeof(p_patch->'description') IS DISTINCT FROM 'string'
     OR length(p_patch->>'description') > 4000) THEN
    RAISE EXCEPTION 'invalid description' USING ERRCODE = '22023';
  END IF;
  IF p_patch ? 'websiteUrl' AND p_patch->'websiteUrl' <> 'null'::jsonb THEN
    v_url := p_patch->>'websiteUrl';
    IF jsonb_typeof(p_patch->'websiteUrl') IS DISTINCT FROM 'string' OR length(v_url) > 2048
       OR v_url ~ '[[:space:][:cntrl:]\\]' OR v_url !~ '^https?://[^/@?#]+([/?#]|$)' THEN
      RAISE EXCEPTION 'invalid website URL' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p_expected IS NOT NULL THEN
    IF jsonb_typeof(p_expected) IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_expected) k)
          IS DISTINCT FROM (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_patch) k) THEN
      RAISE EXCEPTION 'expected fields must match patch' USING ERRCODE = '22023';
    END IF;
    v_current := jsonb_build_object('name', v_org.name, 'description', v_org.description, 'websiteUrl', v_org.website_url);
    FOR v_key IN SELECT jsonb_object_keys(p_expected) LOOP
      IF p_expected->v_key IS DISTINCT FROM v_current->v_key THEN
        RAISE EXCEPTION 'organization details changed' USING ERRCODE = '40001';
      END IF;
    END LOOP;
  END IF;
  IF p_patch <> '{}'::jsonb THEN
    UPDATE public.organizations SET
      name = CASE WHEN p_patch ? 'name' THEN p_patch->>'name' ELSE name END,
      description = CASE WHEN p_patch ? 'description' THEN p_patch->>'description' ELSE description END,
      website_url = CASE WHEN p_patch ? 'websiteUrl' THEN p_patch->>'websiteUrl' ELSE website_url END
    WHERE id = v_org.id RETURNING * INTO v_org;
  END IF;
  RETURN NEXT v_org;
END
$$;
REVOKE ALL ON FUNCTION public.update_organization_details_guarded(text,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_organization_details_guarded(text,jsonb,jsonb) TO app_user;
