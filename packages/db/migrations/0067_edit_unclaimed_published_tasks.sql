-- A maintainer may edit the text (title, goal, body, acceptance criteria) of a published quest nobody has claimed or
-- started (owner decision 2026-12-08, issue #129 A). Every other field, submitted (under review) content, claimed or
-- started quests, superseded quests and model requirements stay frozen.
-- The reviewed snapshot in task_publications.request is untouched; readers compare revisions to show the edit.
-- SECURITY DEFINER so run and build-slot rows hidden from the caller by RLS still block the edit.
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
  IF entry.publication_id IS NULL THEN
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
