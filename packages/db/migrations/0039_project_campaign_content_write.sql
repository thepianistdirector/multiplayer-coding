-- Public campaign authoring only. Existing table grants, policies and other project fields stay unchanged.
CREATE FUNCTION public.update_project_campaign_content_guarded(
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
  v_item jsonb;
  v_new boolean;
  v_pass integer;
  v_bytes bigint := 0;
BEGIN
  SELECT * INTO v_project FROM public.projects
   WHERE id = p_project_id AND visibility = 'PUBLIC' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  -- Exact project.configure role sources. No owner-field/platform-admin shortcut or new capability.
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

  FOR v_pass IN 1..2 LOOP
    v_new := v_pass = 2;
    v_snapshot := CASE WHEN v_new THEN p_content ELSE p_expected END;
    IF v_snapshot IS NULL OR jsonb_typeof(v_snapshot) <> 'object' THEN
      RAISE EXCEPTION 'Campaign content must be an object' USING ERRCODE = '22023';
    END IF;
    IF NOT (v_snapshot ?& ARRAY['descriptionMarkdown', 'storySections', 'links'])
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_snapshot) AS field(key) WHERE key NOT IN ('descriptionMarkdown', 'storySections', 'links'))
       OR jsonb_typeof(v_snapshot->'descriptionMarkdown') <> 'string' THEN
      RAISE EXCEPTION 'Invalid campaign content fields' USING ERRCODE = '22023';
    END IF;
    IF v_new THEN
      IF char_length(v_snapshot->>'descriptionMarkdown') > 100000 THEN
        RAISE EXCEPTION 'Description exceeds 100000 characters' USING ERRCODE = '22001';
      END IF;
      v_bytes := octet_length(v_snapshot->>'descriptionMarkdown');
    END IF;
    IF jsonb_typeof(v_snapshot->'storySections') NOT IN ('array', 'null') THEN
      RAISE EXCEPTION 'Story sections must be an array or null' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_snapshot->'storySections') = 'array' THEN
      IF v_new AND jsonb_array_length(v_snapshot->'storySections') > 20 THEN
        RAISE EXCEPTION 'Too many story sections' USING ERRCODE = '22001';
      END IF;
      FOR v_item IN SELECT value FROM jsonb_array_elements(v_snapshot->'storySections') LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN
          RAISE EXCEPTION 'Invalid story section' USING ERRCODE = '22023';
        END IF;
        IF NOT (v_item ?& ARRAY['heading', 'bodyMarkdown'])
           OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_item) AS field(key) WHERE key NOT IN ('heading', 'bodyMarkdown'))
           OR jsonb_typeof(v_item->'heading') <> 'string' OR jsonb_typeof(v_item->'bodyMarkdown') <> 'string' THEN
          RAISE EXCEPTION 'Invalid story section fields' USING ERRCODE = '22023';
        END IF;
        IF v_new THEN
          IF (v_item->>'heading') !~ '[^[:space:]]' OR char_length(v_item->>'heading') > 160
             OR (v_item->>'bodyMarkdown') !~ '[^[:space:]]' OR char_length(v_item->>'bodyMarkdown') > 20000 THEN
            RAISE EXCEPTION 'Invalid story section text length' USING ERRCODE = '22001';
          END IF;
          v_bytes := v_bytes + octet_length(v_item->>'heading') + octet_length(v_item->>'bodyMarkdown');
        END IF;
      END LOOP;
    END IF;
    IF jsonb_typeof(v_snapshot->'links') NOT IN ('array', 'null') THEN
      RAISE EXCEPTION 'Links must be an array or null' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_snapshot->'links') = 'array' THEN
      IF v_new AND jsonb_array_length(v_snapshot->'links') > 20 THEN
        RAISE EXCEPTION 'Too many campaign links' USING ERRCODE = '22001';
      END IF;
      FOR v_item IN SELECT value FROM jsonb_array_elements(v_snapshot->'links') LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN
          RAISE EXCEPTION 'Invalid campaign link' USING ERRCODE = '22023';
        END IF;
        IF NOT (v_item ?& ARRAY['label', 'url'])
           OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_item) AS field(key) WHERE key NOT IN ('label', 'url'))
           OR jsonb_typeof(v_item->'label') <> 'string' OR jsonb_typeof(v_item->'url') <> 'string' THEN
          RAISE EXCEPTION 'Invalid campaign link fields' USING ERRCODE = '22023';
        END IF;
        IF v_new THEN
          IF (v_item->>'label') !~ '[^[:space:]]' OR char_length(v_item->>'label') > 120
             OR char_length(v_item->>'url') > 2048 OR (v_item->>'url') !~* '^https?://[^/[:space:]?#]+' THEN
            RAISE EXCEPTION 'Invalid campaign link text' USING ERRCODE = '22023';
          END IF;
          v_bytes := v_bytes + octet_length(v_item->>'label') + octet_length(v_item->>'url');
        END IF;
      END LOOP;
    END IF;
    IF v_new AND v_bytes > 300000 THEN
      RAISE EXCEPTION 'Campaign content exceeds 300000 UTF8 bytes' USING ERRCODE = '22001';
    END IF;
  END LOOP;

  IF jsonb_build_object('descriptionMarkdown', v_project.description_markdown,
      'storySections', v_project.campaign_story_sections, 'links', v_project.campaign_links)
      IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'Campaign content changed; reload before saving' USING ERRCODE = 'P0002';
  END IF;
  RETURN QUERY UPDATE public.projects SET
    description_markdown = p_content->>'descriptionMarkdown',
    campaign_story_sections = NULLIF(p_content->'storySections', 'null'::jsonb),
    campaign_links = NULLIF(p_content->'links', 'null'::jsonb)
   WHERE id = v_project.id RETURNING *;
END;
$$;
REVOKE ALL ON FUNCTION public.update_project_campaign_content_guarded(text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_project_campaign_content_guarded(text, jsonb, jsonb) TO app_user;
