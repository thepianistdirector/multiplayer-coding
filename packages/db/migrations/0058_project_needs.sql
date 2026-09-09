-- Structured contributor needs; existing capabilities and target publication rules remain authoritative.
CREATE FUNCTION public.project_need_skill_key(p_label text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, public, pg_temp
AS $$ SELECT translate(btrim(p_label, E' \t\n\r\f\013'), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') $$;
REVOKE ALL ON FUNCTION public.project_need_skill_key(text) FROM PUBLIC;

CREATE FUNCTION public.normalize_project_need_content(p_content jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_target jsonb;
  v_item jsonb;
  v_label text;
  v_key text;
  v_keys text[] := '{}';
  v_skills jsonb := '[]';
  v_whitespace text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object' THEN
    RAISE EXCEPTION 'Invalid need content' USING ERRCODE = '22023';
  END IF;
  IF NOT (p_content ?& ARRAY['kind','summary','skills','destination'])
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_content) k WHERE k NOT IN ('kind','summary','skills','destination'))
     OR jsonb_typeof(p_content->'kind') <> 'string'
     OR p_content->>'kind' NOT IN ('DEVELOPMENT','DESIGN','DOCUMENTATION','TESTING','OTHER')
     OR jsonb_typeof(p_content->'summary') <> 'string'
     OR char_length(p_content->>'summary') NOT BETWEEN 1 AND 500
     OR btrim(p_content->>'summary', v_whitespace) = ''
     OR jsonb_typeof(p_content->'skills') <> 'array' THEN
    RAISE EXCEPTION 'Invalid need fields' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_content->'skills') > 12 THEN
    RAISE EXCEPTION 'Too many skills' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_content->'skills') LOOP
    IF jsonb_typeof(v_item) <> 'string' THEN RAISE EXCEPTION 'Invalid skill' USING ERRCODE = '22023'; END IF;
    v_label := v_item #>> '{}';
    v_key := public.project_need_skill_key(v_label);
    IF char_length(v_label) NOT BETWEEN 1 AND 60 OR btrim(v_label, v_whitespace) = '' OR v_key = '' THEN
      RAISE EXCEPTION 'Invalid skill label' USING ERRCODE = '22023';
    END IF;
    IF NOT (v_key = ANY(v_keys)) THEN
      v_keys := array_append(v_keys, v_key);
      v_skills := v_skills || jsonb_build_array(v_label);
    END IF;
  END LOOP;
  v_target := p_content->'destination';
  IF jsonb_typeof(v_target) <> 'object' THEN RAISE EXCEPTION 'Invalid destination' USING ERRCODE = '22023'; END IF;
  IF NOT (v_target ? 'kind') OR jsonb_typeof(v_target->'kind') <> 'string'
     OR v_target->>'kind' NOT IN ('PROJECT','TASK','PROPOSAL','CHANNEL')
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_target) k WHERE k NOT IN ('kind','id')) THEN
    RAISE EXCEPTION 'Invalid destination fields' USING ERRCODE = '22023';
  END IF;
  IF v_target->>'kind' = 'PROJECT' THEN
    IF v_target ? 'id' THEN RAISE EXCEPTION 'Project target has no ID' USING ERRCODE = '22023'; END IF;
  ELSIF NOT (v_target ? 'id') OR jsonb_typeof(v_target->'id') <> 'string'
      OR char_length(v_target->>'id') NOT BETWEEN 1 AND 200
      OR (v_target->>'id') !~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$' THEN
    RAISE EXCEPTION 'Invalid destination ID' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object('kind', p_content->'kind', 'summary', p_content->'summary', 'skills', v_skills, 'destination', v_target);
END;
$$;
REVOKE ALL ON FUNCTION public.normalize_project_need_content(jsonb) FROM PUBLIC;

CREATE TABLE public.project_needs (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 200 AND id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$'),
  project_id text NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  creator_actor_id text NOT NULL,
  request_key text NOT NULL CHECK (char_length(request_key) BETWEEN 8 AND 200 AND request_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$'),
  creation_content jsonb NOT NULL,
  kind text NOT NULL CHECK (kind IN ('DEVELOPMENT','DESIGN','DOCUMENTATION','TESTING','OTHER')),
  status text NOT NULL CHECK (status IN ('OPEN','FILLED','CLOSED')),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 500),
  skills text[] NOT NULL,
  skill_keys text[] NOT NULL,
  destination_kind text NOT NULL CHECK (destination_kind IN ('PROJECT','TASK','PROPOSAL','CHANNEL')),
  destination_id text,
  revision integer NOT NULL CHECK (revision >= 1),
  created_at bigint NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  updated_at bigint NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991),
  CONSTRAINT project_needs_destination_check CHECK ((destination_kind = 'PROJECT' AND destination_id IS NULL) OR (destination_kind <> 'PROJECT' AND destination_id IS NOT NULL AND char_length(destination_id) BETWEEN 1 AND 200 AND destination_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$')),
  UNIQUE(project_id, creator_actor_id, request_key)
);
CREATE INDEX project_needs_project_status_page ON public.project_needs(project_id, status, created_at DESC, id COLLATE "C" DESC);
CREATE INDEX project_needs_open_page ON public.project_needs(created_at DESC, id COLLATE "C" DESC) WHERE status = 'OPEN';
CREATE INDEX project_needs_skill_keys ON public.project_needs USING gin(skill_keys);

CREATE FUNCTION public.can_configure_project_needs(p_project_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.project_members WHERE project_id = p_project_id AND user_id = public.current_app_user() AND role IN ('OWNER','ADMIN'))
    OR EXISTS (SELECT 1 FROM public.projects p JOIN public.org_members m ON m.organization_id = p.organization_id WHERE p.id = p_project_id AND m.user_id = public.current_app_user() AND m.role IN ('ORG_OWNER','ORG_ADMIN'))
$$;
REVOKE ALL ON FUNCTION public.can_configure_project_needs(text) FROM PUBLIC;

-- A definer lookup must enforce target scope/publication explicitly, including when the caller is an editor.
CREATE FUNCTION public.project_need_destination_readable(p_project_id text, p_kind text, p_id text, p_anonymous boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = p_project_id
    AND CASE WHEN p_anonymous THEN p.visibility = 'PUBLIC' AND p.status <> 'DRAFT' ELSE public.can_read_project_content(p.id) END
    AND CASE p_kind
      WHEN 'PROJECT' THEN p_id IS NULL
      WHEN 'CHANNEL' THEN EXISTS (SELECT 1 FROM public.channels c WHERE c.project_id = p.id AND c.id = p_id)
      WHEN 'TASK' THEN EXISTS (SELECT 1 FROM public.tasks t WHERE t.project_id = p.id AND t.id = p_id
        AND ((NOT p_anonymous AND public.can_manage_task_publication(p.id)) OR EXISTS (SELECT 1 FROM public.task_publication_entries e WHERE e.task_id = t.id AND e.project_id = p.id AND e.state IN ('LEGACY_UNREVIEWED','PUBLISHED'))))
      WHEN 'PROPOSAL' THEN EXISTS (SELECT 1 FROM public.proposals pr WHERE pr.project_id = p.id AND pr.id = p_id
        AND ((NOT p_anonymous AND public.can_manage_task_publication(p.id)) OR NOT EXISTS (SELECT 1 FROM public.task_publication_entries e WHERE e.proposal_id = pr.id AND NOT e.poll_visible)))
      ELSE false END)
$$;
REVOKE ALL ON FUNCTION public.project_need_destination_readable(text,text,text,boolean) FROM PUBLIC;
ALTER TABLE public.project_needs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_needs FORCE ROW LEVEL SECURITY;
CREATE POLICY project_needs_read ON public.project_needs FOR SELECT TO app_user USING (
  public.can_read_project_content(project_id) AND (public.can_configure_project_needs(project_id) OR public.project_need_destination_readable(project_id,destination_kind,destination_id,false))
);
CREATE POLICY project_needs_service ON public.project_needs FOR ALL TO app_service USING (true) WITH CHECK (true);

CREATE FUNCTION public.write_project_need_guarded(p_project_id text, p_operation text, p_need_id text, p_request_key text, p_expected integer, p_content jsonb, p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects;
  v_need public.project_needs;
  v_actor text := public.current_app_user();
  v_project_role text;
  v_org_role text;
  v_content jsonb;
  v_current jsonb;
  v_equal boolean;
  v_created boolean := false;
  v_kind text;
  v_id text;
  v_at bigint;
BEGIN
  IF p_operation IS NULL OR p_operation NOT IN ('PUBLISH','UPDATE','STATUS') OR p_need_id IS NULL OR char_length(p_need_id) NOT BETWEEN 1 AND 200 OR p_need_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$' THEN
    RAISE EXCEPTION 'Invalid need operation' USING ERRCODE = '22023';
  END IF;
  IF p_operation = 'PUBLISH' THEN
    IF p_request_key IS NULL OR char_length(p_request_key) NOT BETWEEN 8 AND 200 OR p_request_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$' OR p_expected IS NOT NULL OR p_status IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid publish request' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF p_request_key IS NOT NULL OR p_expected IS NULL OR p_expected < 1 OR p_expected >= 2147483647 THEN RAISE EXCEPTION 'Invalid expected revision' USING ERRCODE = '22023'; END IF;
    IF p_operation = 'STATUS' AND (p_content IS NOT NULL OR p_status IS NULL OR p_status NOT IN ('OPEN','FILLED','CLOSED')) THEN RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023'; END IF;
    IF p_operation = 'UPDATE' AND p_status IS NOT NULL THEN RAISE EXCEPTION 'Unexpected status' USING ERRCODE = '22023'; END IF;
  END IF;
  IF p_operation IN ('PUBLISH','UPDATE') THEN v_content := public.normalize_project_need_content(p_content); END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_view_project(p_project_id) THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = '02000'; END IF;
  SELECT role INTO v_project_role FROM public.project_members WHERE project_id = v_project.id AND user_id = v_actor FOR SHARE;
  IF v_project.organization_id IS NOT NULL THEN
    SELECT role INTO v_org_role FROM public.org_members WHERE organization_id = v_project.organization_id AND user_id = v_actor FOR SHARE;
  END IF;
  IF NOT (COALESCE(v_project_role IN ('OWNER','ADMIN'), false) OR COALESCE(v_org_role IN ('ORG_OWNER','ORG_ADMIN'), false)) THEN
    RAISE EXCEPTION 'Project configure capability is required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.can_read_project_content(v_project.id) THEN RAISE EXCEPTION 'Project content not found' USING ERRCODE = '02000'; END IF;
  IF p_operation = 'PUBLISH' THEN
    SELECT * INTO v_need FROM public.project_needs WHERE project_id = p_project_id AND creator_actor_id = v_actor AND request_key = p_request_key FOR UPDATE;
    IF FOUND THEN
      IF v_need.creation_content IS DISTINCT FROM v_content THEN RAISE EXCEPTION 'Request key already used' USING ERRCODE = 'P0002'; END IF;
      RETURN jsonb_build_object('need', to_jsonb(v_need) - ARRAY['creator_actor_id','request_key','creation_content','skill_keys'], 'created', false);
    END IF;
  ELSE
    SELECT * INTO v_need FROM public.project_needs WHERE id = p_need_id AND project_id = p_project_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Project need not found' USING ERRCODE = '02000'; END IF;
    v_current := jsonb_build_object('kind',v_need.kind,'summary',v_need.summary,'skills',to_jsonb(v_need.skills),'destination',CASE WHEN v_need.destination_kind = 'PROJECT' THEN jsonb_build_object('kind','PROJECT') ELSE jsonb_build_object('kind',v_need.destination_kind,'id',v_need.destination_id) END);
    v_equal := CASE WHEN p_operation = 'UPDATE' THEN v_current = v_content ELSE v_need.status = p_status END;
    IF v_need.revision <> p_expected THEN
      IF v_need.revision <> p_expected + 1 OR NOT v_equal THEN RAISE EXCEPTION 'Project need changed' USING ERRCODE = 'P0002'; END IF;
    END IF;
    IF v_equal THEN RETURN jsonb_build_object('need', to_jsonb(v_need) - ARRAY['creator_actor_id','request_key','creation_content','skill_keys'], 'created', false); END IF;
    IF p_operation = 'STATUS' THEN v_content := v_current; END IF;
  END IF;
  -- Lock existing destination and publication rows against deletion/visibility edits until commit.
  -- Reads always revalidate later visibility changes and never invent a durable public link.
  IF p_operation <> 'STATUS' OR p_status = 'OPEN' THEN
    v_kind := v_content->'destination'->>'kind'; v_id := v_content->'destination'->>'id';
    IF v_kind = 'TASK' THEN
      PERFORM 1 FROM public.tasks WHERE id = v_id AND project_id = p_project_id FOR SHARE;
      PERFORM 1 FROM public.task_publication_entries WHERE task_id = v_id FOR SHARE;
    ELSIF v_kind = 'PROPOSAL' THEN
      PERFORM 1 FROM public.proposals WHERE id = v_id AND project_id = p_project_id FOR SHARE;
      PERFORM 1 FROM public.task_publication_entries WHERE proposal_id = v_id FOR SHARE;
    ELSIF v_kind = 'CHANNEL' THEN PERFORM 1 FROM public.channels WHERE id = v_id AND project_id = p_project_id FOR SHARE;
    END IF;
    IF NOT public.project_need_destination_readable(p_project_id,v_kind,v_id,v_project.visibility = 'PUBLIC' AND CASE WHEN p_operation = 'PUBLISH' THEN true WHEN p_operation = 'STATUS' THEN p_status = 'OPEN' ELSE v_need.status = 'OPEN' END) THEN
      RAISE EXCEPTION 'Need destination is unavailable' USING ERRCODE = '02000';
    END IF;
  END IF;
  v_at := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  IF p_operation = 'PUBLISH' THEN
    INSERT INTO public.project_needs(id,project_id,creator_actor_id,request_key,creation_content,kind,status,summary,skills,skill_keys,destination_kind,destination_id,revision,created_at,updated_at)
    VALUES (p_need_id,p_project_id,v_actor,p_request_key,v_content,v_content->>'kind','OPEN',v_content->>'summary',ARRAY(SELECT jsonb_array_elements_text(v_content->'skills')),ARRAY(SELECT public.project_need_skill_key(value) FROM jsonb_array_elements_text(v_content->'skills')),v_kind,v_id,1,v_at,v_at) RETURNING * INTO v_need;
    v_created := true;
  ELSIF p_operation = 'UPDATE' THEN
    UPDATE public.project_needs SET kind = v_content->>'kind', summary = v_content->>'summary', skills = ARRAY(SELECT jsonb_array_elements_text(v_content->'skills')), skill_keys = ARRAY(SELECT public.project_need_skill_key(value) FROM jsonb_array_elements_text(v_content->'skills')), destination_kind = v_kind, destination_id = v_id, revision = revision + 1, updated_at = v_at WHERE id = v_need.id RETURNING * INTO v_need;
  ELSE
    UPDATE public.project_needs SET status = p_status, revision = revision + 1, updated_at = v_at WHERE id = v_need.id RETURNING * INTO v_need;
  END IF;
  RETURN jsonb_build_object('need', to_jsonb(v_need) - ARRAY['creator_actor_id','request_key','creation_content','skill_keys'], 'created', v_created);
END;
$$;
REVOKE ALL ON FUNCTION public.write_project_need_guarded(text,text,text,text,integer,jsonb,text) FROM PUBLIC;

-- Creation recovery is a read under the same current editor authority; keys remain private.
CREATE FUNCTION public.find_created_project_need_guarded(p_project_id text, p_request_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects;
  v_need public.project_needs;
  v_actor text := public.current_app_user();
  v_project_role text;
  v_org_role text;
BEGIN
  IF p_request_key IS NULL OR char_length(p_request_key) NOT BETWEEN 8 AND 200 OR p_request_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$' THEN RAISE EXCEPTION 'Invalid request key' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id FOR SHARE;
  IF NOT FOUND OR NOT public.can_view_project(p_project_id) THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = '02000'; END IF;
  SELECT role INTO v_project_role FROM public.project_members WHERE project_id = v_project.id AND user_id = v_actor FOR SHARE;
  IF v_project.organization_id IS NOT NULL THEN SELECT role INTO v_org_role FROM public.org_members WHERE organization_id = v_project.organization_id AND user_id = v_actor FOR SHARE; END IF;
  IF NOT (COALESCE(v_project_role IN ('OWNER','ADMIN'),false) OR COALESCE(v_org_role IN ('ORG_OWNER','ORG_ADMIN'),false)) THEN RAISE EXCEPTION 'Project configure capability is required' USING ERRCODE = '42501'; END IF;
  IF NOT public.can_read_project_content(v_project.id) THEN RAISE EXCEPTION 'Project content not found' USING ERRCODE = '02000'; END IF;
  SELECT * INTO v_need FROM public.project_needs WHERE project_id = p_project_id AND creator_actor_id = v_actor AND request_key = p_request_key;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN to_jsonb(v_need) - ARRAY['creator_actor_id','request_key','creation_content','skill_keys'];
END;
$$;
REVOKE ALL ON FUNCTION public.find_created_project_need_guarded(text,text) FROM PUBLIC;

-- Only the new objects are reset: inherited role defaults must not expose private
-- creation fields or grant callers extra function execution/table writes.
DO $$
DECLARE target record; grantee_sql text;
BEGIN
  FOR target IN
    SELECT DISTINCT a.grantee FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE c.oid='public.project_needs'::regclass AND a.grantee<>c.relowner
  LOOP
    grantee_sql := CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
    EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.project_needs FROM %s',grantee_sql);
  END LOOP;
  FOR target IN
    SELECT DISTINCT p.oid::regprocedure AS signature,a.grantee FROM pg_catalog.pg_proc p
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    WHERE p.oid IN (
      'public.project_need_skill_key(text)'::regprocedure,
      'public.normalize_project_need_content(jsonb)'::regprocedure,
      'public.can_configure_project_needs(text)'::regprocedure,
      'public.project_need_destination_readable(text,text,text,boolean)'::regprocedure,
      'public.write_project_need_guarded(text,text,text,text,integer,jsonb,text)'::regprocedure,
      'public.find_created_project_need_guarded(text,text)'::regprocedure
    ) AND a.grantee<>p.proowner
  LOOP
    grantee_sql := CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
    EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.project_need_skill_key(text) TO app_user, app_service;
GRANT EXECUTE ON FUNCTION public.can_configure_project_needs(text) TO app_user;
GRANT EXECUTE ON FUNCTION public.project_need_destination_readable(text,text,text,boolean) TO app_user;
GRANT SELECT (id,project_id,kind,status,summary,skills,skill_keys,destination_kind,destination_id,revision,created_at,updated_at) ON public.project_needs TO app_user;
GRANT SELECT, INSERT, UPDATE ON public.project_needs TO app_service;
GRANT EXECUTE ON FUNCTION public.write_project_need_guarded(text,text,text,text,integer,jsonb,text) TO app_user;
GRANT EXECUTE ON FUNCTION public.find_created_project_need_guarded(text,text) TO app_user;
