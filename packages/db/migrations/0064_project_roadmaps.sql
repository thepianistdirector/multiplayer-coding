-- A project's long-term roadmap for people (vision, horizons, quarters). Anyone who can read the
-- project's content reads it; only project.configure holders write it, through the guarded function.
-- The server validates the exact shape; the database bounds type and size (256 KiB covers the
-- parser's largest output, 35,520 code points, even with every character JSON-escaped).
CREATE TABLE project_roadmaps (
 project_id text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 roadmap jsonb NOT NULL CHECK(jsonb_typeof(roadmap)='object' AND octet_length(roadmap::text)<=262144),
 updated_by text REFERENCES users(id) ON DELETE SET NULL,
 updated_at bigint NOT NULL CHECK(updated_at>0)
);
ALTER TABLE project_roadmaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_roadmaps FORCE ROW LEVEL SECURITY;
CREATE POLICY project_roadmaps_read ON project_roadmaps FOR SELECT TO app_user
 USING(public.can_read_project_content(project_id));

-- Returns one row (the saved updated_at, or NULL after a removal) or no row when the project is not
-- readable. P0002: the caller's expected updated_at is stale. 42501: no project.configure role.
CREATE FUNCTION save_project_roadmap_guarded(p_project_id text, p_expected_updated_at bigint, p_roadmap jsonb, p_now bigint)
RETURNS TABLE(updated_at bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor text:=public.current_app_user(); v_current bigint; v_next bigint;
BEGIN
 PERFORM 1 FROM public.projects p WHERE p.id=p_project_id FOR UPDATE;
 IF NOT FOUND OR NOT public.can_read_project_content(p_project_id) THEN RETURN; END IF;
 PERFORM 1 FROM public.project_members m WHERE m.project_id=p_project_id AND m.user_id=v_actor FOR SHARE;
 PERFORM 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id
  WHERE p.id=p_project_id AND m.user_id=v_actor FOR SHARE OF m;
 -- A membership DELETE may commit while either lock waits. Re-read content visibility at the new
 -- statement snapshot before writing, as confirm_project_progress_baseline does.
 IF NOT public.can_read_project_content(p_project_id) THEN RETURN; END IF;
 IF v_actor IS NULL OR NOT (
  EXISTS(SELECT 1 FROM public.project_members m WHERE m.project_id=p_project_id AND m.user_id=v_actor AND m.role IN ('OWNER','ADMIN'))
  OR EXISTS(SELECT 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id
   WHERE p.id=p_project_id AND m.user_id=v_actor AND m.role IN ('ORG_OWNER','ORG_ADMIN'))
 ) THEN RAISE EXCEPTION 'missing project.configure capability' USING ERRCODE='42501'; END IF;
 IF p_roadmap IS NOT NULL AND (jsonb_typeof(p_roadmap)<>'object' OR octet_length(p_roadmap::text)>262144) THEN
  RAISE EXCEPTION 'invalid roadmap' USING ERRCODE='22023';
 END IF;
 SELECT r.updated_at INTO v_current FROM public.project_roadmaps r WHERE r.project_id=p_project_id FOR UPDATE;
 IF v_current IS DISTINCT FROM p_expected_updated_at THEN
  RAISE EXCEPTION 'roadmap changed' USING ERRCODE='P0002';
 END IF;
 IF p_roadmap IS NULL THEN
  DELETE FROM public.project_roadmaps r WHERE r.project_id=p_project_id;
  RETURN QUERY SELECT NULL::bigint;
  RETURN;
 END IF;
 v_next:=GREATEST(p_now,COALESCE(v_current,0)+1);
 INSERT INTO public.project_roadmaps AS r(project_id,roadmap,updated_by,updated_at)
  VALUES(p_project_id,p_roadmap,v_actor,v_next)
  ON CONFLICT(project_id) DO UPDATE SET roadmap=EXCLUDED.roadmap,updated_by=EXCLUDED.updated_by,updated_at=EXCLUDED.updated_at;
 RETURN QUERY SELECT v_next;
END $$;

-- New objects can inherit pre-existing default grants. Remove those object ACLs
-- without changing any role, default privileges, or unrelated object.
DO $$
DECLARE target record; grantee_sql text;
BEGIN
 FOR target IN
  SELECT DISTINCT c.relname,a.grantee FROM pg_catalog.pg_class c
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
  WHERE c.oid='public.project_roadmaps'::regclass AND a.grantee<>c.relowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s',target.relname,grantee_sql);
 END LOOP;
 FOR target IN
  SELECT DISTINCT p.oid::regprocedure AS signature,a.grantee FROM pg_catalog.pg_proc p
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
  WHERE p.oid='public.save_project_roadmap_guarded(text,bigint,jsonb,bigint)'::regprocedure
   AND a.grantee<>p.proowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
 END LOOP;
END $$;
GRANT SELECT(project_id,roadmap,updated_at) ON project_roadmaps TO app_user;
GRANT EXECUTE ON FUNCTION save_project_roadmap_guarded(text,bigint,jsonb,bigint) TO app_user;
