-- Live placement is separate from the exact text, requirements and plans that passed review.
-- This migration never publishes a task or changes an existing row. The owner enables writes
-- separately, after every reader and the claim path understand the overlay.
CREATE TABLE public.project_quest_plans (
  project_id text PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  generation bigint NOT NULL CHECK (generation>0),
  content jsonb NOT NULL CHECK (jsonb_typeof(content)='object' AND octet_length(content::text)<=1048576)
);
ALTER TABLE public.project_quest_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_quest_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY quest_plans_read ON public.project_quest_plans FOR SELECT TO app_user
  USING (public.can_read_project_content(project_id));
CREATE TABLE public.quest_plan_release (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.quest_plan_release DEFAULT VALUES;

-- A per-row stamp avoids updating a project row while a claim holds a task lock.
-- The constant default is metadata-only. The ordered set also detects plain deletions.
CREATE SEQUENCE public.quest_plan_clock AS bigint NO CYCLE;
CREATE FUNCTION public.stamp_quest_plan_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='gauntlet_pulls' THEN
    IF TG_OP='INSERT' OR (NEW.project_id,NEW.task_id,NEW.linked_task_ids)
      IS DISTINCT FROM (OLD.project_id,OLD.task_id,OLD.linked_task_ids) THEN
      -- Unlike task_id, the list of alternative links has no foreign key.
      PERFORM 1 FROM public.projects WHERE id=NEW.project_id FOR KEY SHARE;
      PERFORM 1 FROM public.tasks WHERE project_id=NEW.project_id
        AND (id=NEW.task_id OR id=ANY(NEW.linked_task_ids)) ORDER BY id FOR UPDATE;
    END IF;
  END IF;
  NEW.quest_plan_generation:=nextval('public.quest_plan_clock'::regclass);
  RETURN NEW;
END $$;
DO $$
DECLARE relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['tasks','task_publication_entries','task_publications','runs','build_slots','gauntlet_pulls']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN quest_plan_generation bigint NOT NULL DEFAULT 0', relation_name);
    EXECUTE format('CREATE TRIGGER zz_quest_plan_stamp BEFORE INSERT OR UPDATE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.stamp_quest_plan_source()', relation_name);
  END LOOP;
END $$;

CREATE FUNCTION public.can_edit_quest_plan(p_project text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT COALESCE(public.can_read_project_content(p_project),false) AND EXISTS (
    SELECT 1 FROM public.project_members m WHERE m.project_id=p_project
      AND m.user_id=public.current_app_user() AND m.role IN ('OWNER','ADMIN'))
$$;

CREATE FUNCTION public.quest_plan_version(p_project text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT public.can_edit_quest_plan(p_project) THEN
    RAISE EXCEPTION 'Project owner or admin required' USING ERRCODE='42501';
  END IF;
  RETURN (
    WITH inputs AS (
      SELECT 'task' AS kind,id,quest_plan_generation AS stamp FROM public.tasks WHERE project_id=p_project
      UNION ALL SELECT 'entry',task_id,quest_plan_generation FROM public.task_publication_entries WHERE project_id=p_project
      UNION ALL SELECT 'publication',id,quest_plan_generation FROM public.task_publications WHERE project_id=p_project
      UNION ALL SELECT 'run',id,quest_plan_generation FROM public.runs WHERE project_id=p_project
      UNION ALL SELECT 'slot',id,quest_plan_generation FROM public.build_slots WHERE project_id=p_project
      UNION ALL SELECT 'pull',id,quest_plan_generation FROM public.gauntlet_pulls WHERE project_id=p_project
      UNION ALL SELECT 'plan',project_id,generation FROM public.project_quest_plans WHERE project_id=p_project
      UNION ALL SELECT 'roadmap',project_id,updated_at FROM public.project_roadmaps WHERE project_id=p_project
    )
    SELECT encode(sha256(convert_to(jsonb_build_array(p_project,
      jsonb_agg(jsonb_build_array(kind,id,stamp) ORDER BY kind COLLATE "C",id COLLATE "C"))::text,'UTF8')),'hex')
    FROM inputs
  );
END $$;

-- Remove any inherited default ACLs on the new objects, including PUBLIC EXECUTE.
DO $$
DECLARE target record; recipient text;
BEGIN
  FOR target IN
    SELECT DISTINCT format('%s public.%I',CASE WHEN c.relkind='S' THEN 'SEQUENCE' ELSE 'TABLE' END,c.relname) AS object_name,a.grantee
    FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault(
      CASE WHEN c.relkind='S' THEN 's' ELSE 'r' END::"char",c.relowner))) a
    WHERE c.oid IN ('public.project_quest_plans'::regclass,'public.quest_plan_release'::regclass,'public.quest_plan_clock'::regclass)
      AND a.grantee<>c.relowner
    UNION
    SELECT DISTINCT format('FUNCTION %s',p.oid::regprocedure),a.grantee
    FROM pg_catalog.pg_proc p
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    WHERE p.pronamespace='public'::regnamespace AND p.proname IN (
      'stamp_quest_plan_source',
      'can_edit_quest_plan',
      'quest_plan_version') AND a.grantee<>p.proowner
  LOOP
    recipient:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(target.grantee)) END;
    EXECUTE format('REVOKE ALL PRIVILEGES ON %s FROM %s',target.object_name,recipient);
  END LOOP;
END $$;
GRANT SELECT(project_id,content) ON public.project_quest_plans TO app_user;
GRANT EXECUTE ON FUNCTION public.can_edit_quest_plan(text) TO app_user;
GRANT EXECUTE ON FUNCTION public.quest_plan_version(text) TO app_user;
