-- A maintainer publishes a quest in one step (owner decision 2026-12-09, #203 B1): no poll, frozen plan or review
-- behind it. Such a quest's entry is PUBLISHED with no publication.
ALTER TABLE public.task_publication_entries DROP CONSTRAINT task_publication_entries_check;
ALTER TABLE public.task_publication_entries ADD CONSTRAINT task_publication_entries_check CHECK (
  (publication_id IS NULL AND proposal_id IS NULL AND state IN ('DRAFT', 'LEGACY_UNREVIEWED', 'PUBLISHED'))
  OR (publication_id IS NOT NULL AND proposal_id IS NOT NULL AND state IN ('SUBMITTED', 'PUBLISHED'))
);

-- 0067's edit guard, now keyed on the quest being published rather than on it having a publication.
CREATE OR REPLACE FUNCTION public.guard_task_publication_content() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  entry public.task_publication_entries;
BEGIN
  IF (NEW.title, NEW.revision, NEW.revision_id, NEW.revision_hash, NEW.fields, NEW.model_requirement)
     IS NOT DISTINCT FROM (OLD.title, OLD.revision, OLD.revision_id, OLD.revision_hash, OLD.fields, OLD.model_requirement) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO entry FROM public.task_publication_entries WHERE task_id = OLD.id;
  IF entry.publication_id IS NULL AND entry.state IS DISTINCT FROM 'PUBLISHED' THEN
    RETURN NEW;
  END IF;
  IF entry.state = 'PUBLISHED'
     AND public.can_manage_task_publication(OLD.project_id)
     AND (NEW.fields - ARRAY['title','goal','body','acceptanceCriteria']) IS NOT DISTINCT FROM (OLD.fields - ARRAY['title','goal','body','acceptanceCriteria'])
     -- A real edit is one new revision: new id, new content hash, title kept equal to the saved fields, so readers
     -- comparing the hash with the reviewed one always see it. A save that changes nothing material is a server no-op.
     AND NEW.title = NEW.fields->>'title'
     AND NEW.revision = OLD.revision + 1
     AND NEW.revision_id IS DISTINCT FROM OLD.revision_id
     AND NEW.revision_hash IS DISTINCT FROM OLD.revision_hash
     AND OLD.claim IS NULL AND NEW.claim IS NULL
     AND OLD.status IN ('BACKLOG', 'READY') AND NEW.status = OLD.status
     AND OLD.supersession IS NULL AND NEW.supersession IS NULL
     AND NEW.model_requirement IS NOT DISTINCT FROM OLD.model_requirement
     AND NOT EXISTS (SELECT 1 FROM public.runs WHERE task_id = OLD.id)
     AND NOT EXISTS (SELECT 1 FROM public.build_slots WHERE task_id = OLD.id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Submitted, claimed or started task content is immutable' USING ERRCODE = '22023';
END $$;
REVOKE ALL ON FUNCTION public.guard_task_publication_content() FROM PUBLIC;

-- 0071's close, accepting a published quest with or without a publication.
CREATE OR REPLACE FUNCTION public.close_open_quest_guarded(
  p_project_id text, p_task_id text, p_expected jsonb, p_reason text
) RETURNS SETOF public.tasks
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_task public.tasks;
  v_project public.projects;
  v_actor text := public.current_app_user();
  v_project_role text;
  v_org_role text;
  v_entry public.task_publication_entries;
BEGIN
  -- A project the caller cannot see answers like a missing one, and is never locked.
  SELECT * INTO v_project FROM public.projects WHERE id = p_project_id AND public.can_view_project(id) FOR SHARE;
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
     OR p_reason IS NULL OR p_reason !~ '[^[:space:]]' OR char_length(p_reason) > 2000 THEN
    RAISE EXCEPTION 'Invalid closure input' USING ERRCODE = '22001';
  END IF;
  -- Lock the task before any check, as claimTask does, so a concurrent claim and a close never both succeed.
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id AND project_id = v_project.id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_task.revision_id IS DISTINCT FROM p_expected->>'revisionId'
     OR v_task.revision_hash IS DISTINCT FROM p_expected->>'revisionHash'
     OR COALESCE(v_task.supersession->>'previousStatus', v_task.status) IS DISTINCT FROM p_expected->>'status'
     OR COALESCE(v_task.model_requirement, 'null'::jsonb) IS DISTINCT FROM p_expected->'modelRequirement' THEN
    RAISE EXCEPTION 'Task changed' USING ERRCODE = 'P0002';
  END IF;
  IF v_task.supersession IS NOT NULL AND v_task.supersession <> 'null'::jsonb THEN
    IF v_task.supersession->>'kind' IS DISTINCT FROM 'closed' OR v_task.supersession->>'reason' IS DISTINCT FROM p_reason THEN
      RAISE EXCEPTION 'Task already has a different closure or supersession record' USING ERRCODE = 'P0002';
    END IF;
    RETURN NEXT v_task; RETURN;
  END IF;
  SELECT * INTO v_entry FROM public.task_publication_entries WHERE task_id = v_task.id AND project_id = v_project.id FOR SHARE;
  IF v_task.status NOT IN ('BACKLOG','READY') OR (v_task.claim IS NOT NULL AND v_task.claim <> 'null'::jsonb)
     OR NOT FOUND
     OR v_entry.state NOT IN ('LEGACY_UNREVIEWED', 'PUBLISHED') THEN
    RAISE EXCEPTION 'Only unclaimed, open published quests or legacy tasks can be closed' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pledges WHERE task_id = v_task.id)
     OR EXISTS (SELECT 1 FROM public.runs WHERE task_id = v_task.id)
     OR EXISTS (SELECT 1 FROM public.build_slots WHERE task_id = v_task.id)
     OR EXISTS (SELECT 1 FROM public.manifests WHERE manifest->>'taskId' = v_task.id) THEN
    RAISE EXCEPTION 'Task has execution, pledge or build-slot history' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY UPDATE public.tasks SET status = 'CANCELLED', supersession = jsonb_build_object(
    'kind', 'closed', 'previousStatus', v_task.status,
    'taskRevisionId', v_task.revision_id, 'taskRevisionHash', v_task.revision_hash,
    'reason', p_reason, 'createdBy', v_actor,
    'createdAt', floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
  ) WHERE id = v_task.id RETURNING *;
END $$;
