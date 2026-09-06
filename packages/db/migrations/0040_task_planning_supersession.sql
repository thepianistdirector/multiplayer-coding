-- Planning closure and claim exclusion, not a runner-execution revocation mechanism.
-- Existing tasks, publication entries, instructions and history are not backfilled.
ALTER TABLE public.tasks ADD COLUMN supersession jsonb NULL;

CREATE FUNCTION public.guard_task_supersession() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND OLD.supersession IS NOT NULL THEN
    IF (NEW.supersession, NEW.title, NEW.fields, NEW.revision, NEW.revision_id, NEW.revision_hash, NEW.model_requirement, NEW.status, NEW.claim)
       IS DISTINCT FROM (OLD.supersession, OLD.title, OLD.fields, OLD.revision, OLD.revision_id, OLD.revision_hash, OLD.model_requirement, OLD.status, OLD.claim) THEN
      RAISE EXCEPTION 'Superseded task instructions and planning closure are preserved' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF NEW.supersession IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.supersession IS NULL)
     AND current_user::regrole <> (SELECT relowner FROM pg_class WHERE oid = TG_RELID) THEN
    RAISE EXCEPTION 'Use the guarded legacy task supersession function' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_task_supersession() FROM PUBLIC;
CREATE TRIGGER task_supersession_guard BEFORE INSERT OR UPDATE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.guard_task_supersession();

CREATE FUNCTION public.supersede_legacy_task_guarded(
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
     OR v_plan.review->>'status' IS DISTINCT FROM 'PASSED' OR v_plan.review->'evidence'->>'kind' IS DISTINCT FROM 'provider'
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
REVOKE ALL ON FUNCTION public.supersede_legacy_task_guarded(text,text,jsonb,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.supersede_legacy_task_guarded(text,text,jsonb,text,text,bigint) TO app_user;
