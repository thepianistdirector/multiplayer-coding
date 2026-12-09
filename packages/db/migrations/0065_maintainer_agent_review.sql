-- Plan review run by the maintainer's own agent (owner decision 2026-12-08): a passed review may carry
-- evidence kind 'maintainer_agent' as well as 'provider'. Each gate below is its previous definition with only the
-- accepted evidence kinds widened; 'fixture' and a missing kind stay rejected.

DROP POLICY task_publications_read ON task_publications;
CREATE POLICY task_publications_read ON task_publications FOR SELECT USING (
  can_view_project(project_id) AND (can_manage_task_publication(project_id)
    OR (status IN ('REVIEWED', 'PUBLISHED', 'REJECTED') AND review ->> 'status' = 'PASSED'
      AND review -> 'evidence' ->> 'kind' IN ('provider', 'maintainer_agent')))
);

CREATE OR REPLACE FUNCTION public.supersede_legacy_task_guarded(
  p_project_id text, p_task_id text, p_expected jsonb,
  p_replacement_id text, p_reason text, p_now bigint
) RETURNS SETOF public.tasks
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_task public.tasks;
  v_project public.projects;
  v_plan public.task_publications;
  v_poll public.proposals;
  v_actor text := public.current_app_user();
  v_project_role text;
  v_org_role text;
  v_expected_status text;
BEGIN
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id AND visibility = 'PUBLIC' FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT role INTO v_project_role FROM public.project_members WHERE project_id = v_project.id AND user_id = v_actor FOR SHARE;
  IF v_project.organization_id IS NOT NULL THEN
    SELECT role INTO v_org_role FROM public.org_members WHERE organization_id = v_project.organization_id AND user_id = v_actor FOR SHARE;
  END IF;
  IF NOT (COALESCE(v_project_role IN ('OWNER','ADMIN','MAINTAINER'), false) OR COALESCE(v_org_role IN ('ORG_OWNER','ORG_ADMIN'), false)) THEN
    RAISE EXCEPTION 'Task create capability is required' USING ERRCODE = '42501';
  END IF;
  IF p_expected IS NULL OR jsonb_typeof(p_expected) <> 'object' THEN
    RAISE EXCEPTION 'Invalid expected task' USING ERRCODE = '22001';
  END IF;
  IF NOT (p_expected ?& ARRAY['revisionId','revisionHash','status','modelRequirement'])
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_expected) AS f(key) WHERE key NOT IN ('revisionId','revisionHash','status','modelRequirement'))
     OR jsonb_typeof(p_expected->'revisionId') <> 'string' OR jsonb_typeof(p_expected->'revisionHash') <> 'string'
     OR jsonb_typeof(p_expected->'status') <> 'string' OR p_expected->>'status' NOT IN ('BACKLOG','READY')
     OR jsonb_typeof(p_expected->'modelRequirement') NOT IN ('object','null')
     OR p_reason IS NULL OR p_reason !~ '[^[:space:]]' OR char_length(p_reason) > 2000
     OR p_replacement_id IS NULL OR char_length(p_replacement_id) NOT BETWEEN 1 AND 160 OR p_now IS NULL THEN
    RAISE EXCEPTION 'Invalid supersession input' USING ERRCODE = '22001';
  END IF;
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id AND project_id = v_project.id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  v_expected_status := COALESCE(v_task.supersession->>'previousStatus', v_task.status);
  IF v_task.revision_id IS DISTINCT FROM p_expected->>'revisionId'
     OR v_task.revision_hash IS DISTINCT FROM p_expected->>'revisionHash'
     OR v_expected_status IS DISTINCT FROM p_expected->>'status'
     OR COALESCE(v_task.model_requirement, 'null'::jsonb) IS DISTINCT FROM p_expected->'modelRequirement' THEN
    RAISE EXCEPTION 'Task changed' USING ERRCODE = 'P0002';
  END IF;
  IF v_task.supersession IS NOT NULL THEN
    IF v_task.supersession->>'replacementPublicationId' IS DISTINCT FROM p_replacement_id OR v_task.supersession->>'reason' IS DISTINCT FROM p_reason THEN
      RAISE EXCEPTION 'Task already has a different supersession record' USING ERRCODE = 'P0002';
    END IF;
    RETURN NEXT v_task; RETURN;
  END IF;
  IF v_task.status NOT IN ('BACKLOG','READY') OR (v_task.claim IS NOT NULL AND v_task.claim <> 'null'::jsonb)
     OR NOT EXISTS (SELECT 1 FROM public.task_publication_entries WHERE task_id = v_task.id AND project_id = v_project.id AND state = 'LEGACY_UNREVIEWED' AND publication_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.task_publications p, LATERAL jsonb_array_elements(p.request->'snapshot'->'tasks') item WHERE item->>'taskId' = v_task.id) THEN
    RAISE EXCEPTION 'Only unclaimed, unsubmitted open legacy tasks can be superseded' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pledges WHERE task_id = v_task.id)
     OR EXISTS (SELECT 1 FROM public.runs WHERE task_id = v_task.id)
     OR EXISTS (SELECT 1 FROM public.build_slots WHERE task_id = v_task.id)
     OR EXISTS (SELECT 1 FROM public.manifests WHERE manifest->>'taskId' = v_task.id) THEN
    RAISE EXCEPTION 'Task has execution, pledge or build-slot history' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_plan FROM public.task_publications WHERE id = p_replacement_id AND project_id = v_project.id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a published replacement from this project' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_poll FROM public.proposals WHERE id = v_plan.proposal_id AND project_id = v_project.id FOR SHARE;
  IF NOT FOUND OR v_plan.status <> 'PUBLISHED' OR v_plan.published_at IS NULL
     OR v_plan.review->>'status' IS DISTINCT FROM 'PASSED' OR (v_plan.review->'evidence'->>'kind' IN ('provider','maintainer_agent')) IS NOT TRUE
     OR v_plan.review->>'scope' IS DISTINCT FROM 'TEXTUAL_PREPUBLICATION_REVIEW'
     OR v_plan.review->>'requestId' IS DISTINCT FROM v_plan.request->>'requestId'
     OR v_plan.review->>'snapshotHash' IS DISTINCT FROM v_plan.request->>'snapshotHash'
     OR v_poll.status <> 'DECIDED_APPROVED' OR v_poll.approved_option_key IS DISTINCT FROM v_plan.option_key
     OR v_plan.request->'snapshot'->>'projectId' IS DISTINCT FROM v_project.id
     OR v_plan.request->'snapshot'->'approval'->>'proposalId' IS DISTINCT FROM v_poll.id
     OR v_plan.request->'snapshot'->'approval'->>'optionKey' IS DISTINCT FROM v_plan.option_key THEN
    RAISE EXCEPTION 'Choose an actually published replacement plan from this project' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY UPDATE public.tasks SET status = 'CANCELLED', supersession = jsonb_build_object(
    'replacementPublicationId', v_plan.id, 'replacementProposalId', v_poll.id,
    'replacementSnapshotHash', v_plan.request->>'snapshotHash',
    'replacementPlanTitle', v_plan.request->'snapshot'->'approval'->>'title',
    'previousStatus', v_task.status, 'taskRevisionId', v_task.revision_id, 'taskRevisionHash', v_task.revision_hash,
    'reason', p_reason, 'createdBy', v_actor, 'createdAt', p_now
  ) WHERE id = v_task.id RETURNING *;
END $$;

CREATE OR REPLACE FUNCTION confirm_project_progress_baseline(p_slug text)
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
   AND p.review->>'status'='PASSED' AND p.review->'evidence'->>'kind' IN ('provider','maintainer_agent')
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
