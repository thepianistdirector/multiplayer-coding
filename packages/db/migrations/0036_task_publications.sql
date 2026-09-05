-- Prospective product publication lifecycle. Existing tasks remain explicitly unreviewed.
CREATE TABLE task_publications (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  proposal_id text NOT NULL UNIQUE REFERENCES proposals(id) ON DELETE CASCADE,
  option_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('SUBMITTED', 'REVIEWED', 'PUBLISHED', 'REJECTED')),
  request jsonb NOT NULL,
  review jsonb NOT NULL,
  review_attempt jsonb,
  created_by text NOT NULL REFERENCES users(id),
  created_at bigint NOT NULL,
  published_at bigint,
  CHECK (request ->> 'requestId' = review ->> 'requestId'),
  CHECK (request ->> 'snapshotHash' = review ->> 'snapshotHash')
);
CREATE INDEX task_publications_project_idx ON task_publications(project_id);

-- Separate small visibility metadata from the private immutable snapshot.
CREATE TABLE task_publication_entries (
  task_id text PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('LEGACY_UNREVIEWED', 'DRAFT', 'SUBMITTED', 'PUBLISHED')),
  publication_id text REFERENCES task_publications(id) ON DELETE CASCADE,
  proposal_id text REFERENCES proposals(id) ON DELETE CASCADE,
  poll_visible boolean NOT NULL DEFAULT false,
  CHECK ((publication_id IS NULL AND proposal_id IS NULL AND state IN ('DRAFT', 'LEGACY_UNREVIEWED'))
      OR (publication_id IS NOT NULL AND proposal_id IS NOT NULL AND state IN ('SUBMITTED', 'PUBLISHED')))
);
CREATE INDEX task_publication_entries_project_idx ON task_publication_entries(project_id);
CREATE INDEX task_publication_entries_publication_idx ON task_publication_entries(publication_id);
CREATE INDEX task_publication_entries_proposal_idx ON task_publication_entries(proposal_id);
INSERT INTO task_publication_entries(task_id, project_id, state)
SELECT id, project_id, 'LEGACY_UNREVIEWED' FROM tasks;

-- Reuse the project/org roles that carry the existing task.create capability.
CREATE FUNCTION can_manage_task_publication(p_project_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.project_members
    WHERE project_id = p_project_id AND user_id = public.current_app_user()
      AND role IN ('OWNER', 'ADMIN', 'MAINTAINER'))
  OR EXISTS (SELECT 1 FROM public.projects p JOIN public.org_members om ON om.organization_id = p.organization_id
    WHERE p.id = p_project_id AND om.user_id = public.current_app_user()
      AND om.role IN ('ORG_OWNER', 'ORG_ADMIN'));
$$;
REVOKE ALL ON FUNCTION can_manage_task_publication(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_manage_task_publication(text) TO app_user;

ALTER TABLE task_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_publication_entries ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON task_publications, task_publication_entries TO app_user;
CREATE POLICY task_publications_read ON task_publications FOR SELECT USING (
  can_view_project(project_id) AND (can_manage_task_publication(project_id)
    OR (status IN ('REVIEWED', 'PUBLISHED', 'REJECTED') AND review ->> 'status' = 'PASSED'
      AND review -> 'evidence' ->> 'kind' = 'provider'))
);
CREATE POLICY task_publications_insert ON task_publications FOR INSERT WITH CHECK (can_manage_task_publication(project_id));
CREATE POLICY task_publications_update ON task_publications FOR UPDATE
  USING (can_manage_task_publication(project_id)) WITH CHECK (can_manage_task_publication(project_id));
CREATE POLICY task_publication_entries_read ON task_publication_entries FOR SELECT USING (can_view_project(project_id));
CREATE POLICY task_publication_entries_insert ON task_publication_entries FOR INSERT WITH CHECK (can_manage_task_publication(project_id));
CREATE POLICY task_publication_entries_update ON task_publication_entries FOR UPDATE
  USING (can_manage_task_publication(project_id)) WITH CHECK (can_manage_task_publication(project_id));

-- Add a publication predicate alongside existing project visibility rules.
CREATE POLICY tasks_publication_read ON tasks AS RESTRICTIVE FOR SELECT USING (
  can_manage_task_publication(project_id) OR EXISTS (
    SELECT 1 FROM task_publication_entries e WHERE e.task_id = tasks.id
      AND e.state IN ('LEGACY_UNREVIEWED', 'PUBLISHED'))
);
CREATE POLICY proposals_publication_read ON proposals AS RESTRICTIVE FOR SELECT USING (
  can_manage_task_publication(project_id) OR NOT EXISTS (
    SELECT 1 FROM task_publication_entries e WHERE e.proposal_id = proposals.id AND NOT e.poll_visible)
);

CREATE FUNCTION register_task_publication_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  INSERT INTO public.task_publication_entries(task_id, project_id, state) VALUES (NEW.id, NEW.project_id, 'DRAFT');
  RETURN NEW;
END $$;
CREATE TRIGGER task_publication_draft AFTER INSERT ON tasks
FOR EACH ROW EXECUTE FUNCTION register_task_publication_draft();

CREATE FUNCTION guard_task_publication_content() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF (NEW.title, NEW.revision, NEW.revision_id, NEW.revision_hash, NEW.fields, NEW.model_requirement)
     IS DISTINCT FROM (OLD.title, OLD.revision, OLD.revision_id, OLD.revision_hash, OLD.fields, OLD.model_requirement)
     AND EXISTS (SELECT 1 FROM public.task_publication_entries WHERE task_id = OLD.id AND publication_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Submitted task content is immutable; create a new task version and poll' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER task_publication_content BEFORE UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION guard_task_publication_content();

CREATE FUNCTION guard_publication_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF (NEW.id, NEW.project_id, NEW.proposal_id, NEW.option_key, NEW.request, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.project_id, OLD.proposal_id, OLD.option_key, OLD.request, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'Task publication snapshot is immutable' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER publication_snapshot BEFORE UPDATE ON task_publications
FOR EACH ROW EXECUTE FUNCTION guard_publication_snapshot();

CREATE FUNCTION guard_publication_poll_content() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF (NEW.title, NEW.body, NEW.revision, NEW.poll_policy, NEW.advisory)
     IS DISTINCT FROM (OLD.title, OLD.body, OLD.revision, OLD.poll_policy, OLD.advisory)
     AND EXISTS (SELECT 1 FROM public.task_publication_entries WHERE proposal_id = OLD.id) THEN
    RAISE EXCEPTION 'Poll content is bound to an immutable task publication' USING ERRCODE = '22023';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('VOTING', 'DECIDED_APPROVED', 'DECIDED_REJECTED')
     AND EXISTS (SELECT 1 FROM public.task_publication_entries WHERE proposal_id = OLD.id AND NOT poll_visible) THEN
    RAISE EXCEPTION 'Task plan review is pending' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER publication_poll_content BEFORE UPDATE ON proposals
FOR EACH ROW EXECUTE FUNCTION guard_publication_poll_content();

CREATE FUNCTION guard_publication_poll_option() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.task_publication_entries WHERE proposal_id = COALESCE(NEW.proposal_id, OLD.proposal_id)) THEN
    RAISE EXCEPTION 'Poll options are bound to an immutable task publication' USING ERRCODE = '22023';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER publication_poll_option BEFORE INSERT OR UPDATE OR DELETE ON proposal_options
FOR EACH ROW EXECUTE FUNCTION guard_publication_poll_option();

REVOKE ALL ON FUNCTION register_task_publication_draft(), guard_task_publication_content(), guard_publication_snapshot(), guard_publication_poll_content(), guard_publication_poll_option() FROM PUBLIC;
