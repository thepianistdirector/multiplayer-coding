-- The original denominator is confirmed once from current published scope.
-- Current progress remains live; this record never re-baselines after publication.
CREATE TABLE project_progress_baselines (
 project_id text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 confirmed_by text REFERENCES users(id) ON DELETE SET NULL,
 task_count integer NOT NULL CHECK(task_count>0),
 wave_count integer NOT NULL CHECK(wave_count>=0 AND wave_count<=task_count),
 confirmed_at bigint NOT NULL,
 scope jsonb NOT NULL CHECK(jsonb_typeof(scope)='array' AND jsonb_array_length(scope)=task_count)
);
ALTER TABLE project_progress_baselines ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_progress_baselines FORCE ROW LEVEL SECURITY;
CREATE POLICY project_progress_baselines_read ON project_progress_baselines FOR SELECT TO app_user
 USING(public.can_read_project_content(project_id));

CREATE FUNCTION preserve_project_progress_baseline() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF (NEW.project_id,NEW.task_count,NEW.wave_count,NEW.confirmed_at,NEW.scope)
    IS DISTINCT FROM (OLD.project_id,OLD.task_count,OLD.wave_count,OLD.confirmed_at,OLD.scope)
 OR (NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by AND NEW.confirmed_by IS NOT NULL) THEN
  RAISE EXCEPTION 'original project baseline is immutable' USING ERRCODE='55000';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER project_progress_baseline_immutable BEFORE UPDATE ON project_progress_baselines
 FOR EACH ROW EXECUTE FUNCTION preserve_project_progress_baseline();

CREATE FUNCTION confirm_project_progress_baseline(p_slug text)
RETURNS TABLE(project_id text,task_count integer,wave_count integer,confirmed_at bigint,created boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_project text; v_actor text:=public.current_app_user(); v_row public.project_progress_baselines%ROWTYPE;
BEGIN
 -- Serializes first confirmation and prevents project visibility/org reassignment
 -- while authority and the published scope are captured.
 SELECT p.id INTO v_project FROM public.projects p WHERE p.slug=p_slug FOR UPDATE;
 IF v_project IS NULL OR NOT public.can_read_project_content(v_project) THEN
  RAISE EXCEPTION 'published project scope not found' USING ERRCODE='P0002';
 END IF;
 PERFORM 1 FROM public.project_members m WHERE m.project_id=v_project AND m.user_id=v_actor FOR SHARE;
 PERFORM 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id
  WHERE p.id=v_project AND m.user_id=v_actor FOR SHARE OF m;
 -- A membership DELETE may commit while either lock waits. Re-read content
 -- visibility at the new statement snapshot before returning or creating a baseline.
 IF NOT public.can_read_project_content(v_project) THEN
  RAISE EXCEPTION 'published project scope not found' USING ERRCODE='P0002';
 END IF;
 IF v_actor IS NULL OR NOT (
  EXISTS(SELECT 1 FROM public.project_members m WHERE m.project_id=v_project AND m.user_id=v_actor AND m.role IN ('OWNER','ADMIN'))
  OR EXISTS(SELECT 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id
   WHERE p.id=v_project AND m.user_id=v_actor AND m.role IN ('ORG_OWNER','ORG_ADMIN'))
 ) THEN RAISE EXCEPTION 'missing project.configure capability' USING ERRCODE='42501'; END IF;
 SELECT b.* INTO v_row FROM public.project_progress_baselines b WHERE b.project_id=v_project;
 IF FOUND THEN RETURN QUERY SELECT v_row.project_id,v_row.task_count,v_row.wave_count,v_row.confirmed_at,false; RETURN; END IF;

 -- This one statement reads all execution/provenance inputs at one MVCC snapshot.
 WITH selected_publications AS MATERIALIZED (
  SELECT p.id,p.project_id,p.request FROM public.task_publications p WHERE p.project_id=v_project
   AND p.status='PUBLISHED' AND p.published_at IS NOT NULL
   AND p.review->>'status'='PASSED' AND p.review->'evidence'->>'kind'='provider'
   AND p.review->>'scope'='TEXTUAL_PREPUBLICATION_REVIEW'
   AND p.review->>'requestId'=p.request->>'requestId'
   AND p.review->>'snapshotHash'=p.request->>'snapshotHash'
   AND p.request->'snapshot'->>'projectId'=p.project_id
 ), frozen AS MATERIALIZED (
  SELECT p.id AS publication_id,p.project_id,d.item->>'taskId' AS task_id,d.ordinality,
   CASE WHEN p.request->'snapshot'->>'schemaVersion' IN ('2','3') THEN d.item->>'waveId' END AS wave_id
  FROM selected_publications p CROSS JOIN LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') WITH ORDINALITY d(item,ordinality)
 ), current_tasks AS (
  SELECT DISTINCT ON(t.id) t.id,f.publication_id,f.wave_id
  FROM frozen f JOIN public.task_publication_entries e ON e.task_id=f.task_id AND e.project_id=f.project_id
   AND e.publication_id=f.publication_id AND e.state='PUBLISHED'
  JOIN public.tasks t ON t.id=e.task_id AND t.project_id=e.project_id
  WHERE t.status<>'CANCELLED' AND (t.supersession IS NULL OR t.supersession='null'::jsonb)
  ORDER BY t.id,f.ordinality
 ) SELECT count(*)::integer,
  count(DISTINCT (t.publication_id,t.wave_id)) FILTER(WHERE t.wave_id IS NOT NULL)::integer,
  COALESCE(jsonb_agg(jsonb_build_object('taskId',t.id,'publicationId',t.publication_id,'waveId',t.wave_id) ORDER BY t.id),'[]'::jsonb)
 INTO v_row.task_count,v_row.wave_count,v_row.scope FROM current_tasks t;
 IF v_row.task_count=0 THEN RAISE EXCEPTION 'publish at least one current task before confirming the original baseline' USING ERRCODE='P0001'; END IF;
 INSERT INTO public.project_progress_baselines AS b(project_id,confirmed_by,task_count,wave_count,confirmed_at,scope)
 VALUES(v_project,v_actor,v_row.task_count,v_row.wave_count,(extract(epoch FROM clock_timestamp())*1000)::bigint,v_row.scope)
 RETURNING b.* INTO v_row;
 RETURN QUERY SELECT v_row.project_id,v_row.task_count,v_row.wave_count,v_row.confirmed_at,true;
END $$;

-- New objects can inherit pre-existing default grants. Remove those object ACLs
-- without changing any role, default privileges, or unrelated object.
DO $$
DECLARE target record; grantee_sql text;
BEGIN
 FOR target IN
  SELECT DISTINCT c.relname,a.grantee FROM pg_catalog.pg_class c
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
  WHERE c.oid='public.project_progress_baselines'::regclass AND a.grantee<>c.relowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s',target.relname,grantee_sql);
 END LOOP;
 FOR target IN
  SELECT DISTINCT p.oid::regprocedure AS signature,a.grantee FROM pg_catalog.pg_proc p
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
  WHERE p.oid IN ('public.preserve_project_progress_baseline()'::regprocedure,'public.confirm_project_progress_baseline(text)'::regprocedure)
   AND a.grantee<>p.proowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
 END LOOP;
END $$;
GRANT SELECT(project_id,task_count,wave_count,confirmed_at) ON project_progress_baselines TO app_user;
GRANT EXECUTE ON FUNCTION confirm_project_progress_baseline(text) TO app_user;
