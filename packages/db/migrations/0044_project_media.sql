-- Bounded publication-image exception to ADR 0006: small still-image bytes remain in
-- the authoritative row until a real configured object-store path is approved.
CREATE TABLE public.project_media (
  id text PRIMARY KEY,
  owner_user_id text NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  upload_key text NOT NULL,
  project_id text REFERENCES public.projects (id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes bytea NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 2097152),
  alt_text text NOT NULL DEFAULT '',
  caption text NOT NULL DEFAULT '',
  is_reference boolean NOT NULL DEFAULT false,
  position integer,
  created_at bigint NOT NULL,
  expires_at bigint,
  attached_at bigint,
  CONSTRAINT project_media_upload_key_length CHECK (char_length(upload_key) BETWEEN 8 AND 200),
  CONSTRAINT project_media_byte_size_exact CHECK (octet_length(bytes) = byte_size),
  CONSTRAINT project_media_alt_text_length CHECK (char_length(alt_text) <= 300),
  CONSTRAINT project_media_caption_length CHECK (char_length(caption) <= 500),
  CONSTRAINT project_media_state CHECK (
    (project_id IS NULL AND position IS NULL AND expires_at IS NOT NULL AND attached_at IS NULL)
    OR
    (project_id IS NOT NULL AND position IS NOT NULL AND position >= 0 AND expires_at IS NULL AND attached_at IS NOT NULL)
  ),
  UNIQUE (owner_user_id, upload_key),
  CONSTRAINT project_media_project_position_unique UNIQUE (project_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX project_media_staged_expiry_idx
  ON public.project_media (owner_user_id, expires_at)
  WHERE project_id IS NULL;

COMMENT ON TABLE public.project_media IS
  'Bounded JPEG/PNG/WebP publication images; temporary Postgres bytea exception to ADR 0006.';

ALTER TABLE public.project_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_media FORCE ROW LEVEL SECURITY;

CREATE POLICY project_media_service_all ON public.project_media
  FOR ALL TO app_service USING (true) WITH CHECK (true);

CREATE POLICY project_media_select ON public.project_media
  FOR SELECT TO app_user USING (
    (project_id IS NULL
      AND owner_user_id = public.current_app_user()
      AND expires_at > floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint)
    OR
    (project_id IS NOT NULL AND public.can_view_project(project_id))
  );

CREATE POLICY project_media_insert_staged ON public.project_media
  FOR INSERT TO app_user WITH CHECK (
    owner_user_id = public.current_app_user()
    AND project_id IS NULL
    AND position IS NULL
    AND attached_at IS NULL
    AND expires_at > floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
  );

-- Table UPDATE/DELETE stay unavailable to app_user. Narrow guarded functions below
-- preserve staging ownership and make attached gallery edits a complete CAS operation.
REVOKE ALL ON public.project_media FROM PUBLIC, app_user;
GRANT SELECT, INSERT ON public.project_media TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_media TO app_service;

CREATE FUNCTION public.delete_staged_project_media_guarded(p_media_id text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user();
  v_now bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  IF v_actor IS NULL THEN RETURN false; END IF;
  DELETE FROM public.project_media
   WHERE id = p_media_id
     AND owner_user_id = v_actor
     AND project_id IS NULL
     AND expires_at > v_now;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.update_staged_project_media_details_guarded(p_selections jsonb)
RETURNS SETOF public.project_media
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user();
  v_now bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_item jsonb;
  v_row public.project_media;
BEGIN
  IF v_actor IS NULL OR p_selections IS NULL OR jsonb_typeof(p_selections) <> 'array'
     OR jsonb_array_length(p_selections) > 12 THEN
    RAISE EXCEPTION 'Invalid staged media details' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_selections))
     <> (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p_selections)) THEN
    RAISE EXCEPTION 'Duplicate media id' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_selections) LOOP
    IF jsonb_typeof(v_item) <> 'object'
       OR NOT (v_item ?& ARRAY['id','altText','caption','isReference'])
       OR EXISTS (
         SELECT 1 FROM jsonb_object_keys(v_item) AS field(key)
         WHERE key NOT IN ('id','altText','caption','isReference')
       )
       OR jsonb_typeof(v_item->'id') <> 'string'
       OR jsonb_typeof(v_item->'altText') <> 'string'
       OR jsonb_typeof(v_item->'caption') <> 'string'
       OR jsonb_typeof(v_item->'isReference') <> 'boolean'
       OR char_length(v_item->>'altText') > 300
       OR char_length(v_item->>'caption') > 500 THEN
      RAISE EXCEPTION 'Invalid staged media details' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_row FROM public.project_media
     WHERE id = v_item->>'id'
       AND owner_user_id = v_actor
       AND project_id IS NULL
       AND expires_at > v_now
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Project media not found' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.project_media SET
      alt_text = v_item->>'altText',
      caption = v_item->>'caption',
      is_reference = (v_item->>'isReference')::boolean
    WHERE id = v_row.id
    RETURNING * INTO v_row;
    RETURN NEXT v_row;
  END LOOP;
END;
$$;

CREATE FUNCTION public.update_project_media_guarded(
  p_project_id text,
  p_expected jsonb,
  p_images jsonb
) RETURNS SETOF public.project_media
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects;
  v_actor text := public.current_app_user();
  v_project_role text;
  v_org_role text;
  v_current jsonb;
  v_item jsonb;
  v_row public.project_media;
  v_now bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_position integer := 0;
  v_bytes bigint := 0;
BEGIN
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT role INTO v_project_role FROM public.project_members
   WHERE project_id = p_project_id AND user_id = v_actor FOR SHARE;
  IF v_project.organization_id IS NOT NULL THEN
    SELECT role INTO v_org_role FROM public.org_members
     WHERE organization_id = v_project.organization_id AND user_id = v_actor FOR SHARE;
  END IF;
  IF NOT (COALESCE(v_project_role IN ('OWNER','ADMIN'), false)
       OR COALESCE(v_org_role IN ('ORG_OWNER','ORG_ADMIN'), false)) THEN
    RAISE EXCEPTION 'Project configure capability is required' USING ERRCODE = '42501';
  END IF;
  IF p_expected IS NULL OR jsonb_typeof(p_expected) <> 'array'
     OR p_images IS NULL OR jsonb_typeof(p_images) <> 'array'
     OR jsonb_array_length(p_expected) > 6 OR jsonb_array_length(p_images) > 6 THEN
    RAISE EXCEPTION 'Invalid project media selections' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_images))
     <> (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p_images)) THEN
    RAISE EXCEPTION 'Duplicate media id' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.project_media WHERE project_id = p_project_id ORDER BY position FOR UPDATE;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', id, 'altText', alt_text, 'caption', caption, 'isReference', is_reference
  ) ORDER BY position), '[]'::jsonb)
  INTO v_current
  FROM public.project_media WHERE project_id = p_project_id;
  IF v_current IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'Project media changed; reload before saving' USING ERRCODE = 'P0002';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_images) LOOP
    IF jsonb_typeof(v_item) <> 'object'
       OR NOT (v_item ?& ARRAY['id','altText','caption','isReference'])
       OR EXISTS (
         SELECT 1 FROM jsonb_object_keys(v_item) AS field(key)
         WHERE key NOT IN ('id','altText','caption','isReference')
       )
       OR jsonb_typeof(v_item->'id') <> 'string'
       OR jsonb_typeof(v_item->'altText') <> 'string'
       OR jsonb_typeof(v_item->'caption') <> 'string'
       OR jsonb_typeof(v_item->'isReference') <> 'boolean'
       OR (v_item->>'altText') !~ '[^[:space:]]'
       OR char_length(v_item->>'altText') > 300
       OR char_length(v_item->>'caption') > 500 THEN
      RAISE EXCEPTION 'Invalid project media selection' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_row FROM public.project_media
     WHERE id = v_item->>'id'
       AND (project_id = p_project_id OR (
         project_id IS NULL AND owner_user_id = v_actor AND expires_at > v_now
       ))
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Project media not found' USING ERRCODE = 'P0001';
    END IF;
    v_bytes := v_bytes + v_row.byte_size;
    IF v_bytes > 8388608 THEN
      RAISE EXCEPTION 'Project media exceeds 8 MiB' USING ERRCODE = '22001';
    END IF;
  END LOOP;

  DELETE FROM public.project_media
   WHERE project_id = p_project_id
     AND NOT (id = ANY(ARRAY(SELECT value->>'id' FROM jsonb_array_elements(p_images))));

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_images) LOOP
    UPDATE public.project_media SET
      project_id = p_project_id,
      position = v_position,
      alt_text = v_item->>'altText',
      caption = v_item->>'caption',
      is_reference = (v_item->>'isReference')::boolean,
      expires_at = NULL,
      attached_at = COALESCE(attached_at, v_now)
    WHERE id = v_item->>'id';
    v_position := v_position + 1;
  END LOOP;

  RETURN QUERY SELECT * FROM public.project_media
    WHERE project_id = p_project_id ORDER BY position;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_staged_project_media_guarded(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_staged_project_media_details_guarded(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_project_media_guarded(text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_staged_project_media_guarded(text) TO app_user;
GRANT EXECUTE ON FUNCTION public.update_staged_project_media_details_guarded(jsonb) TO app_user;
GRANT EXECUTE ON FUNCTION public.update_project_media_guarded(text, jsonb, jsonb) TO app_user;

-- Cleanup and aggregate only the current actor's records, including images in a
-- project they can no longer view. No broader DELETE or hidden row read grant.
CREATE FUNCTION public.prepare_project_media_upload_guarded()
RETURNS TABLE (image_count text, byte_count text, total_byte_count text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user();
  v_now bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Project media actor is required' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('project-media-stage:' || v_actor, 0));
  DELETE FROM public.project_media
    WHERE owner_user_id = v_actor AND project_id IS NULL AND expires_at <= v_now;
  RETURN QUERY SELECT
    count(*) FILTER (WHERE project_id IS NULL)::text,
    COALESCE(sum(byte_size) FILTER (WHERE project_id IS NULL),0)::text,
    COALESCE(sum(byte_size),0)::text
    FROM public.project_media WHERE owner_user_id = v_actor;
END;
$$;
REVOKE ALL ON FUNCTION public.prepare_project_media_upload_guarded() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.prepare_project_media_upload_guarded() TO app_user;

-- Used only by the existing service transaction that creates a project and its
-- repository atomically. No general project/member table grants are required.
CREATE FUNCTION public.attach_project_media_guarded(p_project_id text, p_ids text[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user();
  v_project public.projects;
  v_row public.project_media;
  v_id text;
  v_now bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_bytes bigint := 0;
BEGIN
  IF p_ids IS NULL OR cardinality(p_ids) > 6 OR cardinality(p_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_ids) id) THEN
    RAISE EXCEPTION 'Invalid project media selection' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = 'P0001'; END IF;
  IF v_actor IS NULL OR NOT (
    EXISTS (SELECT 1 FROM public.project_members WHERE project_id=p_project_id AND user_id=v_actor AND role IN ('OWNER','ADMIN'))
    OR EXISTS (SELECT 1 FROM public.org_members WHERE organization_id=v_project.organization_id AND user_id=v_actor AND role IN ('ORG_OWNER','ORG_ADMIN'))
  ) THEN
    RAISE EXCEPTION 'Project configure capability is required' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_media WHERE project_id=p_project_id) THEN
    RAISE EXCEPTION 'Project gallery already exists' USING ERRCODE = 'P0002';
  END IF;
  FOREACH v_id IN ARRAY p_ids LOOP
    SELECT * INTO v_row FROM public.project_media
      WHERE id=v_id AND owner_user_id=v_actor AND project_id IS NULL AND expires_at>v_now FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Project media not found' USING ERRCODE = 'P0001'; END IF;
    IF v_row.alt_text !~ '[^[:space:]]' THEN
      RAISE EXCEPTION 'Alternative text is required' USING ERRCODE = '22023';
    END IF;
    v_bytes := v_bytes + v_row.byte_size;
    IF v_bytes > 8388608 THEN RAISE EXCEPTION 'Project media exceeds 8 MiB' USING ERRCODE = '22001'; END IF;
  END LOOP;
  UPDATE public.project_media AS media SET
    project_id=p_project_id, position=ordered.position-1, expires_at=NULL, attached_at=v_now
    FROM unnest(p_ids) WITH ORDINALITY AS ordered(id,position) WHERE media.id=ordered.id;
END;
$$;
REVOKE ALL ON FUNCTION public.attach_project_media_guarded(text,text[]) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.attach_project_media_guarded(text,text[]) TO app_service;
