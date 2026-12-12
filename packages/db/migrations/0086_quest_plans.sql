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

-- A publication's local wave IDs can repeat in a different publication.
CREATE FUNCTION public.quest_wave_key(p_publication text,p_id text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT 'wave:'||encode(sha256(convert_to(jsonb_build_array(p_publication,p_id)::text,'UTF8')),'hex')
$$;

-- Closing preserves the last placement and edges. Reverting a cleared edge on closure
-- could restore a dependency cycle. A replacement still starts without the old override.
CREATE FUNCTION public.quest_plan_override(p_content jsonb,p_task text,p_publication text,p_supersession jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE WHEN (COALESCE(p_supersession,'null'::jsonb)='null'::jsonb OR p_supersession->>'kind'='closed')
      AND (p_content->'quests'->p_task->'publicationId')=COALESCE(to_jsonb(p_publication),'null'::jsonb)
    THEN p_content->'quests'->p_task ELSE '{}'::jsonb END
$$;

CREATE FUNCTION public.quest_plan_capability(p_project text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object('canPreview',allowed,'canSave',allowed AND EXISTS (
    SELECT 1 FROM public.quest_plan_release WHERE enabled))
  FROM (SELECT public.can_edit_quest_plan(p_project) AS allowed) a
$$;

-- Public plan headings do not need task titles, work evidence or prerequisite graphs.
CREATE FUNCTION public.quest_plan_wave_map(p_project text,p_content jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
  WITH plans AS MATERIALIZED (
    SELECT p.id,p.published_at,p.request->'snapshot'->'waves' AS items
    FROM public.task_publications p WHERE p.project_id=p_project
      AND p.id IN (SELECT publication_id FROM public.task_publication_entries WHERE project_id=p_project AND state='PUBLISHED')
      AND p.request->'snapshot'->>'schemaVersion' IN ('2','3')
      AND p.status = 'PUBLISHED' AND p.published_at IS NOT NULL
      AND p.review->>'status' = 'PASSED' AND p.review->'evidence'->>'kind' IN ('provider', 'maintainer_agent')
      AND p.review->>'scope' = 'TEXTUAL_PREPUBLICATION_REVIEW'
      AND p.review->>'requestId' = p.request->>'requestId'
      AND p.review->>'snapshotHash' = p.request->>'snapshotHash'
      AND p.request->'snapshot'->>'projectId' = p.project_id
  ), inherited AS (
    SELECT public.quest_wave_key(p.id,w.item->>'id') AS key, p.id, p.published_at, w.item, w.pos
    FROM plans p CROSS JOIN LATERAL jsonb_array_elements(p.items) WITH ORDINALITY w(item,pos)
  ), original AS (
    SELECT key,jsonb_build_object('key',key,'id',item->>'id','publicationId',id,'name',item->>'name',
      'startsOn',item->>'startsOn','endsOn',item->>'endsOn') AS wave,
      row_number() OVER (ORDER BY published_at,id COLLATE "C",pos) AS rank
    FROM inherited
  ), combined AS (
    SELECT key, wave, rank FROM original WHERE NOT (p_content->'waves' ? key)
    UNION ALL
    SELECT key,value,NULL FROM jsonb_each(p_content->'waves') WHERE value<>'null'::jsonb
      AND (value->>'publicationId' IS NULL OR key IN (SELECT key FROM original))
  ), waves AS (
    SELECT key,wave||jsonb_build_object('position',row_number() OVER (
      ORDER BY (wave->>'position')::int NULLS LAST,rank,key COLLATE "C")) AS wave FROM combined

  )
  SELECT COALESCE(jsonb_object_agg(key,wave),'{}'::jsonb) FROM waves
$$;

-- Private projection for an authorized editor. Return published metadata only.
-- Materialize plan fields before expanding the frozen arrays, once per publication.
CREATE FUNCTION public.quest_plan_structure(p_project text,p_content jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
  WITH entries AS MATERIALIZED (
    SELECT t.id,t.title,t.revision,t.status,t.created_at,t.claim,t.supersession,e.publication_id,
      public.quest_plan_override(p_content,t.id,e.publication_id,t.supersession) AS patch
    FROM public.tasks t JOIN public.task_publication_entries e ON e.task_id=t.id AND t.project_id=e.project_id
    WHERE t.project_id=p_project AND e.state='PUBLISHED'
  ), plans AS MATERIALIZED (
    SELECT p.id,p.published_at,p.request->'snapshot' AS snapshot
    FROM public.task_publications p WHERE p.project_id=p_project
      AND p.id IN (SELECT publication_id FROM entries)
      AND p.status = 'PUBLISHED' AND p.published_at IS NOT NULL
      AND p.review->>'status' = 'PASSED' AND p.review->'evidence'->>'kind' IN ('provider', 'maintainer_agent')
      AND p.review->>'scope' = 'TEXTUAL_PREPUBLICATION_REVIEW'
      AND p.review->>'requestId' = p.request->>'requestId'
      AND p.review->>'snapshotHash' = p.request->>'snapshotHash'
      AND p.request->'snapshot'->>'projectId' = p.project_id
  ), frozen AS MATERIALIZED (
    SELECT p.id,d.item->>'taskId' AS task_id, d.item->'dependsOnTaskIds' AS deps,d.pos,
      public.quest_wave_key(p.id,d.item->>'waveId') AS wave_key
    FROM plans p CROSS JOIN LATERAL jsonb_array_elements(p.snapshot->'tasks') WITH ORDINALITY d(item,pos)
  ), started AS (
    SELECT task_id FROM public.runs WHERE project_id=p_project
    UNION SELECT task_id FROM public.build_slots WHERE project_id=p_project
    UNION SELECT task_id FROM public.gauntlet_pulls WHERE project_id=p_project
    UNION SELECT unnest(linked_task_ids) FROM public.gauntlet_pulls WHERE project_id=p_project
  ), effective AS MATERIALIZED (
    SELECT e.id,e.title,e.revision,e.status,e.created_at,e.publication_id,d.pos,
      COALESCE(e.patch->'dependsOnQuestIds',d.deps,'[]'::jsonb) AS deps,
      CASE WHEN e.patch ? 'waveKey' THEN e.patch->>'waveKey' ELSE d.wave_key END AS wave_key,
      COALESCE(e.supersession,'null'::jsonb)='null'::jsonb AS current,
      e.status IN ('BACKLOG','READY') AND COALESCE(e.claim,'null'::jsonb)='null'::jsonb AS free
    FROM entries e LEFT JOIN frozen d ON d.id=e.publication_id AND d.task_id=e.id
    WHERE e.publication_id IS NULL OR d.task_id IS NOT NULL
  ), waiting AS (
    SELECT DISTINCT q.id FROM effective q CROSS JOIN LATERAL jsonb_array_elements_text(q.deps) dep(id)
    LEFT JOIN entries pt ON pt.id=dep.id
    WHERE pt.status IS DISTINCT FROM 'DONE' AND pt.status IS DISTINCT FROM 'CANCELLED'
  )
  SELECT jsonb_build_object(
    'waves',public.quest_plan_wave_map(p_project,p_content),
    'quests',COALESCE((SELECT jsonb_object_agg(q.id,jsonb_build_object(
      'questId',q.id,'title',q.title,'revision',q.revision,'status',q.status,
      'publicationId',q.publication_id,'waveKey',q.wave_key,'roadmapPosition',q.pos,
      'dependsOnQuestIds',q.deps,'current',q.current,
      'available',q.free AND NOT EXISTS(SELECT 1 FROM waiting w WHERE w.id=q.id),
      'editable',q.free AND q.current AND NOT EXISTS(SELECT 1 FROM started s WHERE s.task_id=q.id)
    )) FROM effective q),'{}'::jsonb))
$$;

CREATE FUNCTION public.read_quest_plan(p_project text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_version text:=public.quest_plan_version(p_project); v_content jsonb;
BEGIN
  SELECT content INTO v_content FROM public.project_quest_plans WHERE project_id=p_project;
  RETURN jsonb_build_object('version',v_version,'writesEnabled',EXISTS(SELECT 1 FROM public.quest_plan_release WHERE enabled))
    ||public.quest_plan_structure(p_project,COALESCE(v_content,'{"quests":{},"waves":{}}'::jsonb));
END $$;

-- Public display data, under the caller's existing project visibility. Never expose the
-- private work evidence used to decide editability. Projects without edits skip the projection.
CREATE FUNCTION public.current_quest_waves(p_project text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE overlay jsonb;
BEGIN
  SELECT content INTO overlay FROM public.project_quest_plans WHERE project_id=p_project;
  IF NOT FOUND OR NOT COALESCE(public.can_read_project_content(p_project),false) THEN RETURN NULL; END IF;
  RETURN public.quest_plan_wave_map(p_project,overlay);
END $$;

-- A proposal has no side effects. The save calls the same function after acquiring locks.
CREATE FUNCTION public.prepare_quest_plan(p_project text,p_version text,p_edits jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  before_plan jsonb:=public.read_quest_plan(p_project); after_plan jsonb; overlay jsonb;
  waves jsonb:=before_plan->'waves'; quests jsonb:=before_plan->'quests';
  w jsonb; q jsonb; item jsonb; k text; action text; date_key text; day text;
  seen text[]:='{}'; max_position integer; ordering jsonb; ids jsonb; changed jsonb; digest text;
BEGIN
  IF before_plan->>'version' IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'Quest plan changed' USING ERRCODE='40001';
  END IF;
  IF jsonb_typeof(p_edits) IS DISTINCT FROM 'object' OR octet_length(p_edits::text)>65536
     OR p_edits-ARRAY['quests','waves','waveOrder']<>'{}'::jsonb
     OR (p_edits ? 'quests' AND jsonb_typeof(p_edits->'quests')<>'array')
     OR (p_edits ? 'waves' AND jsonb_typeof(p_edits->'waves')<>'array')
     OR (p_edits ? 'waveOrder' AND jsonb_typeof(p_edits->'waveOrder')<>'array')
     OR jsonb_array_length(p_edits->'quests')>100 OR jsonb_array_length(p_edits->'waves')>64
     OR jsonb_array_length(p_edits->'waveOrder')>512 THEN
    RAISE EXCEPTION 'Invalid quest plan edits' USING ERRCODE='22023';
  END IF;
  SELECT content INTO overlay FROM public.project_quest_plans WHERE project_id=p_project;
  overlay:=COALESCE(overlay,'{"waves":{},"quests":{}}'::jsonb);
  SELECT count(*) INTO max_position FROM jsonb_object_keys(waves);
  FOR item IN SELECT value FROM jsonb_array_elements(p_edits->'waves') LOOP
    k:=item->>'key'; action:=item->>'action';
    IF jsonb_typeof(item->'key') IS DISTINCT FROM 'string' OR k=ANY(seen)
       OR action IS NULL OR action NOT IN ('add','edit','remove')
       OR item-ARRAY['action','key','name','startsOn','endsOn']<>'{}'::jsonb THEN
      RAISE EXCEPTION 'Invalid or repeated wave edit' USING ERRCODE='22023';
    END IF;
    seen:=array_append(seen,k);
    IF action='add' THEN
      IF k !~ '^new:[a-z0-9][a-z0-9_-]{0,59}$' OR waves ? k OR overlay->'waves' ? k THEN
        RAISE EXCEPTION 'Use a new wave key' USING ERRCODE='22023';
      END IF;
      max_position:=max_position+1;
      w:=jsonb_build_object('key',k,'id',k,'publicationId',NULL,'startsOn',NULL,'endsOn',NULL,'position',max_position);
    ELSE
      w:=waves->k;
      IF w IS NULL THEN RAISE EXCEPTION 'Unknown quest or wave' USING ERRCODE='22023'; END IF;
    END IF;
    IF action='remove' THEN
      IF item-ARRAY['action','key']<>'{}'::jsonb OR
         EXISTS(SELECT 1 FROM jsonb_each(quests) x WHERE x.value->>'waveKey'=k) THEN
        RAISE EXCEPTION 'Only empty waves can be removed' USING ERRCODE='22023';
      END IF;
      waves:=waves-k;
      overlay:=jsonb_set(overlay,ARRAY['waves',k],'null'::jsonb);
      CONTINUE;
    END IF;
    w:=w||(item-ARRAY['action','key']);
    IF jsonb_typeof(w->'name') IS DISTINCT FROM 'string' OR char_length(w->>'name') NOT BETWEEN 1 AND 80
       OR (w->>'name') ~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])' THEN
      RAISE EXCEPTION 'Give the wave a short name' USING ERRCODE='22023';
    END IF;
    FOREACH date_key IN ARRAY ARRAY['startsOn','endsOn'] LOOP
      day:=w->>date_key;
      IF day IS NOT NULL AND (day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT pg_input_is_valid(day,'date')) THEN
        RAISE EXCEPTION 'Use ISO calendar dates' USING ERRCODE='22023';
      END IF;
    END LOOP;
    IF w->>'startsOn' > w->>'endsOn' THEN RAISE EXCEPTION 'Wave ends before it starts' USING ERRCODE='22023'; END IF;
    waves:=jsonb_set(waves,ARRAY[k],w);
  END LOOP;
  ordering:=p_edits->'waveOrder';
  IF ordering IS NULL THEN
    SELECT COALESCE(jsonb_agg(key ORDER BY (value->>'position')::int),'[]'::jsonb)
    INTO ordering FROM jsonb_each(waves);
  END IF;
  IF jsonb_array_length(ordering)<>(SELECT count(*) FROM jsonb_object_keys(waves))
     OR jsonb_array_length(ordering)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements(ordering))
     OR EXISTS(SELECT 1 FROM jsonb_array_elements(ordering) s
       WHERE jsonb_typeof(s.value)<>'string' OR NOT (waves ? (s.value#>>'{}'))) THEN
    RAISE EXCEPTION 'List each wave key once' USING ERRCODE='22023';
  END IF;
  SELECT COALESCE(jsonb_object_agg(id,(waves->id)||jsonb_build_object('position',pos)),'{}'::jsonb)
  INTO waves FROM jsonb_array_elements_text(ordering) WITH ORDINALITY s(id,pos);
  IF EXISTS (
    SELECT 1 FROM jsonb_each(quests) x WHERE x.value->'editable'='false'
      AND waves->(x.value->>'waveKey') IS DISTINCT FROM before_plan->'waves'->(x.value->>'waveKey')
  ) THEN RAISE EXCEPTION 'A protected quest occupies this wave' USING ERRCODE='22023'; END IF;
  overlay:=jsonb_set(overlay,'{waves}',(overlay->'waves')||waves);
  seen:='{}';
  FOR item IN SELECT value FROM jsonb_array_elements(p_edits->'quests') LOOP
    k:=item->>'questId';
    IF jsonb_typeof(item->'questId') IS DISTINCT FROM 'string' OR k=ANY(seen)
       OR item-ARRAY['questId','waveKey','dependsOnQuestIds']<>'{}'::jsonb
       OR NOT (item ?| ARRAY['waveKey','dependsOnQuestIds']) THEN
      RAISE EXCEPTION 'Invalid or repeated quest edit' USING ERRCODE='22023';
    END IF;
    seen:=array_append(seen,k);
    q:=quests->k;
    IF q IS NULL OR (item->>'waveKey' IS NOT NULL AND
       (jsonb_typeof(item->'waveKey')<>'string' OR NOT (waves ? (item->>'waveKey')))) THEN
      RAISE EXCEPTION 'Unknown quest or wave' USING ERRCODE='22023';
    END IF;
    IF q->'editable' IS DISTINCT FROM 'true'::jsonb THEN
      RAISE EXCEPTION 'Quest is protected' USING ERRCODE='22023';
    END IF;
    ids:=item->'dependsOnQuestIds';
    IF ids IS NOT NULL THEN
      IF jsonb_typeof(ids)<>'array' OR jsonb_array_length(ids)>100 OR ids ? k
         OR jsonb_array_length(ids)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements(ids)) THEN
        RAISE EXCEPTION 'Invalid quest prerequisites' USING ERRCODE='22023';
      END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(ids) dep WHERE jsonb_typeof(dep.value)<>'string'
        OR quests->(dep.value#>>'{}')->'current' IS DISTINCT FROM 'true'::jsonb) THEN
        RAISE EXCEPTION 'Unknown quest or wave' USING ERRCODE='22023';
      END IF;
    END IF;
    overlay:=jsonb_set(overlay,ARRAY['quests',k],
      public.quest_plan_override(overlay,k,q->>'publicationId',NULL)
      ||jsonb_build_object('publicationId',q->'publicationId')||(item-'questId'));
  END LOOP;
  IF octet_length(overlay::text)>1048576 THEN RAISE EXCEPTION 'Quest plan too large' USING ERRCODE='22023'; END IF;
  after_plan:=public.quest_plan_structure(p_project,overlay);
  IF EXISTS (
    WITH RECURSIVE edges(src,dst) AS MATERIALIZED (
      SELECT qv.key,dep.id FROM jsonb_each(after_plan->'quests') qv
      CROSS JOIN LATERAL jsonb_array_elements_text(qv.value->'dependsOnQuestIds') dep(id)
    ), reachable(src,dst) AS (
      SELECT * FROM edges UNION
      SELECT r.src,e.dst FROM reachable r JOIN edges e ON e.src=r.dst
    ) SELECT 1 FROM reachable WHERE src=dst
  ) THEN RAISE EXCEPTION 'Quest prerequisites form a cycle' USING ERRCODE='22023'; END IF;
  SELECT jsonb_object_agg(scope,diff) INTO changed FROM (
    SELECT scope,COALESCE((
      SELECT jsonb_object_agg(key,jsonb_build_object('before',a.value,'after',b.value))
      FROM jsonb_each(before_plan->scope) a FULL JOIN jsonb_each(after_plan->scope) b USING(key)
      WHERE a.value IS DISTINCT FROM b.value
    ),'{}'::jsonb) AS diff FROM unnest(ARRAY['waves','quests']) s(scope)
  ) changes;
  IF changed='{"waves":{},"quests":{}}'::jsonb THEN RAISE EXCEPTION 'No changes' USING ERRCODE='22023'; END IF;
  digest:=encode(sha256(convert_to(jsonb_build_array(p_project,public.current_app_user(),p_version,p_edits,changed)::text,'UTF8')),'hex');
  RETURN jsonb_build_object('version',p_version,'digest',digest,'changes',changed,'overlay',overlay);
END $$;

CREATE FUNCTION public.preview_quest_plan(p_project text,p_version text,p_edits jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT public.prepare_quest_plan(p_project,p_version,p_edits)-'overlay'
$$;

CREATE FUNCTION public.save_quest_plan_guarded(p_project text,p_version text,p_edits jsonb,p_digest text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE prepared jsonb;
BEGIN
  IF NOT public.can_edit_quest_plan(p_project) THEN
    RAISE EXCEPTION 'Project owner or admin required' USING ERRCODE='42501';
  END IF;
  -- A transaction-wide snapshot could miss a new work row or a just-saved edge.
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'Use a fresh read committed transaction' USING ERRCODE='40001';
  END IF;
  PERFORM 1 FROM public.quest_plan_release WHERE enabled FOR SHARE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quest plan saves are disabled' USING ERRCODE='55000'; END IF;
  PERFORM 1 FROM public.projects WHERE id=p_project FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.project_members WHERE project_id=p_project AND user_id=public.current_app_user() FOR SHARE NOWAIT;
  -- Never wait for work in flight. Project and task FK checks serialize new work.
  PERFORM 1 FROM public.tasks WHERE project_id=p_project ORDER BY id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.task_publication_entries WHERE project_id=p_project ORDER BY task_id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.task_publications WHERE project_id=p_project ORDER BY id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.runs WHERE project_id=p_project ORDER BY id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.build_slots WHERE project_id=p_project ORDER BY id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.gauntlet_pulls WHERE project_id=p_project ORDER BY id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.project_roadmaps WHERE project_id=p_project FOR SHARE NOWAIT;
  PERFORM 1 FROM public.project_quest_plans WHERE project_id=p_project FOR UPDATE NOWAIT;
  prepared:=public.prepare_quest_plan(p_project,p_version,p_edits);
  IF prepared->>'digest' IS DISTINCT FROM p_digest THEN
    RAISE EXCEPTION 'Preview changed' USING ERRCODE='40001';
  END IF;
  INSERT INTO public.project_quest_plans(project_id,generation,content)
    VALUES(p_project,nextval('public.quest_plan_clock'::regclass),prepared->'overlay')
    ON CONFLICT(project_id) DO UPDATE SET generation=EXCLUDED.generation,content=EXCLUDED.content;
  RETURN (prepared-'overlay')||jsonb_build_object('version',public.quest_plan_version(p_project));
END $$;

-- Enforce the effective edges in the database even if a preflight read is stale.
-- The guarded claim already holds the task lock. Releasing and returning a claim are unchanged.
CREATE FUNCTION public.guard_quest_plan_claim() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  -- A transaction-wide snapshot could miss a new work row or a just-saved edge.
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'Use a fresh read committed transaction' USING ERRCODE='40001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.task_publication_entries e
    LEFT JOIN public.project_quest_plans layout ON layout.project_id=e.project_id
    LEFT JOIN public.task_publications p ON p.id=e.publication_id AND p.project_id=e.project_id
    LEFT JOIN LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') d(item) ON d.item->>'taskId'=e.task_id
    CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(
      public.quest_plan_override(layout.content,e.task_id,e.publication_id,NEW.supersession)->'dependsOnQuestIds',
      d.item->'dependsOnTaskIds','[]'::jsonb)) dep(id)
    LEFT JOIN public.tasks pt ON pt.id=dep.id AND pt.project_id=e.project_id AND EXISTS (
      SELECT 1 FROM public.task_publication_entries pe WHERE pe.task_id=pt.id AND pe.project_id=e.project_id
        AND pe.state IN ('PUBLISHED','LEGACY_UNREVIEWED'))
    WHERE e.task_id=NEW.id AND e.project_id=NEW.project_id
      AND pt.status IS DISTINCT FROM 'DONE' AND pt.status IS DISTINCT FROM 'CANCELLED'
  ) THEN RAISE EXCEPTION 'Finish the quest prerequisites first' USING ERRCODE='22023'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tasks_quest_plan_claim BEFORE UPDATE OF claim ON public.tasks FOR EACH ROW
  WHEN (NEW.claim IS NOT NULL AND NEW.claim IS DISTINCT FROM OLD.claim)
  EXECUTE FUNCTION public.guard_quest_plan_claim();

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
      'quest_plan_version',
      'quest_wave_key',
      'quest_plan_override',
      'quest_plan_capability',
      'quest_plan_wave_map',
      'quest_plan_structure',
      'read_quest_plan',
      'current_quest_waves',
      'prepare_quest_plan',
      'preview_quest_plan',
      'save_quest_plan_guarded',
      'guard_quest_plan_claim') AND a.grantee<>p.proowner
  LOOP
    recipient:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(target.grantee)) END;
    EXECUTE format('REVOKE ALL PRIVILEGES ON %s FROM %s',target.object_name,recipient);
  END LOOP;
END $$;
GRANT SELECT(project_id,content) ON public.project_quest_plans TO app_user;
GRANT EXECUTE ON FUNCTION public.can_edit_quest_plan(text) TO app_user;
GRANT EXECUTE ON FUNCTION public.quest_plan_version(text) TO app_user;
GRANT EXECUTE ON FUNCTION public.quest_wave_key(text,text) TO app_user;
GRANT EXECUTE ON FUNCTION public.quest_plan_override(jsonb,text,text,jsonb) TO app_user;
GRANT EXECUTE ON FUNCTION public.quest_plan_capability(text) TO app_user;
GRANT EXECUTE ON FUNCTION public.read_quest_plan(text) TO app_user;
GRANT EXECUTE ON FUNCTION public.preview_quest_plan(text,text,jsonb) TO app_user;
GRANT EXECUTE ON FUNCTION public.save_quest_plan_guarded(text,text,jsonb,text) TO app_user;
GRANT EXECUTE ON FUNCTION public.current_quest_waves(text) TO app_user;
