-- Additive planning metadata. No execution manifest/hash or historical publication rewrite.
ALTER TABLE public.tasks ADD COLUMN planning_requirements jsonb, ADD COLUMN planning_source_evidence jsonb;
ALTER TABLE public.tasks ADD CONSTRAINT task_planning_requirements_shape CHECK (
  planning_requirements IS NULL OR (
    jsonb_typeof(planning_requirements) = 'object'
    AND planning_requirements->'schemaVersion' = '1'::jsonb
    AND octet_length(planning_requirements::text) <= 262144
  ) IS TRUE
);

-- Match the narrow application edit boundary even for direct actor-bound SQL writes.
CREATE FUNCTION public.guard_task_planning_requirements() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.planning_requirements IS NULL AND NEW.planning_source_evidence IS NULL THEN RETURN NEW; END IF;
  ELSE
    IF (NEW.planning_requirements,NEW.planning_source_evidence) IS NOT DISTINCT FROM (OLD.planning_requirements,OLD.planning_source_evidence) THEN RETURN NEW; END IF;
    IF NEW.revision <> OLD.revision + 1 OR NEW.revision_id = OLD.revision_id THEN
      RAISE EXCEPTION 'Planning edits require a new task revision' USING ERRCODE='22023';
    END IF;
    IF OLD.supersession IS NOT NULL OR (OLD.claim IS NOT NULL AND OLD.claim <> 'null'::jsonb)
       OR OLD.status NOT IN ('READY','BACKLOG')
       OR NOT EXISTS (SELECT 1 FROM public.task_publication_entries WHERE task_id=OLD.id AND state='DRAFT' AND publication_id IS NULL)
       OR EXISTS (SELECT 1 FROM public.pledges WHERE task_id=OLD.id)
       OR EXISTS (SELECT 1 FROM public.runs WHERE task_id=OLD.id)
       OR EXISTS (SELECT 1 FROM public.build_slots WHERE task_id=OLD.id)
       OR EXISTS (SELECT 1 FROM public.manifests WHERE manifest->>'taskId'=OLD.id) THEN
      RAISE EXCEPTION 'Planning edits require an unclaimed draft without execution history' USING ERRCODE='22023';
    END IF;
  END IF;
  IF NOT public.can_manage_task_publication(NEW.project_id) THEN
    RAISE EXCEPTION 'Project task.create capability is required' USING ERRCODE='42501';
  END IF;
  IF NULLIF(NEW.planning_requirements->'repository'->>'connectionId','') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.repositories WHERE id=NEW.planning_requirements->'repository'->>'connectionId' AND project_id=NEW.project_id AND provider IS NOT NULL AND provider_repository_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Choose a repository connected to this project' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_task_planning_requirements() FROM PUBLIC;
CREATE TRIGGER tasks_planning_requirements_guard BEFORE INSERT OR UPDATE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.guard_task_planning_requirements();
