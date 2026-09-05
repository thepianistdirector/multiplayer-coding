-- Preparation content for named, poll-local waves. Existing snapshots stay untouched.
CREATE TABLE task_publication_drafts (
  proposal_id text PRIMARY KEY REFERENCES proposals(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  plan jsonb NOT NULL,
  updated_by text NOT NULL REFERENCES users(id),
  updated_at bigint NOT NULL
);
CREATE INDEX task_publication_drafts_project_idx ON task_publication_drafts(project_id);
ALTER TABLE task_publication_drafts ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON task_publication_drafts TO app_user;
CREATE POLICY task_publication_drafts_read ON task_publication_drafts FOR SELECT
  USING (can_view_project(project_id) AND can_manage_task_publication(project_id));
CREATE POLICY task_publication_drafts_insert ON task_publication_drafts FOR INSERT
  WITH CHECK (can_manage_task_publication(project_id));
CREATE POLICY task_publication_drafts_update ON task_publication_drafts FOR UPDATE
  USING (can_manage_task_publication(project_id)) WITH CHECK (can_manage_task_publication(project_id));

CREATE FUNCTION guard_task_publication_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF (NEW.proposal_id, NEW.project_id) IS DISTINCT FROM (OLD.proposal_id, OLD.project_id)
     OR EXISTS (SELECT 1 FROM public.task_publications WHERE proposal_id = OLD.proposal_id) THEN
    RAISE EXCEPTION 'Submitted roadmap drafts are immutable; create a new poll and task plan' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER task_publication_draft_frozen BEFORE UPDATE ON task_publication_drafts
FOR EACH ROW EXECUTE FUNCTION guard_task_publication_draft();
