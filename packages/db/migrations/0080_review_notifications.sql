-- Gauntlet verdicts reach the people who act on them (#203 B4).

-- When the current head first passed. Every re-run rewrites evaluated_at, so a queue ordered by it would
-- send the longest wait to the back. A row that had already passed keeps its last evaluation time.
ALTER TABLE public.gauntlet_pulls ADD COLUMN passed_sha text, ADD COLUMN passed_at bigint;
GRANT SELECT (passed_at) ON public.gauntlet_pulls TO app_user;

CREATE FUNCTION public.stamp_gauntlet_pass() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'PASSED' AND NEW.evaluated_sha = NEW.head_sha AND NEW.passed_sha IS DISTINCT FROM NEW.head_sha THEN
    NEW.passed_sha := NEW.head_sha;
    NEW.passed_at := NEW.evaluated_at;
    IF TG_OP = 'UPDATE' THEN
      IF OLD.status = 'PASSED' AND OLD.evaluated_sha = NEW.head_sha THEN NEW.passed_at := OLD.evaluated_at; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.stamp_gauntlet_pass() FROM PUBLIC;

CREATE TRIGGER gauntlet_pulls_stamp_pass
BEFORE INSERT OR UPDATE ON public.gauntlet_pulls
FOR EACH ROW EXECUTE FUNCTION public.stamp_gauntlet_pass();

-- Whether a given person can open a project. Same rules as can_view_project, which only answers for the
-- current user; invitations and platform admins are left out, as neither makes someone owed a notice.
CREATE FUNCTION public.user_can_open_project(p public.projects, p_user_id text) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT (p.visibility = 'PUBLIC' AND p.status <> 'DRAFT')
    OR p.owner_user_id = p_user_id
    OR EXISTS (SELECT 1 FROM public.project_members m WHERE m.project_id = p.id AND m.user_id = p_user_id)
    OR (p.visibility = 'PRIVATE' AND EXISTS (
      SELECT 1 FROM public.org_members o WHERE o.organization_id = p.organization_id AND o.user_id = p_user_id));
$$;
REVOKE ALL ON FUNCTION public.user_can_open_project(public.projects, text) FROM PUBLIC;

-- Passed on the current head: everyone who can review it. Bounced on the current head: the author, when
-- their GitHub account is linked here. Both only if they can open the project. The notification id is built
-- from the pull request, the head and the person, so a re-run or a later update tells nobody twice.
CREATE FUNCTION public.notify_gauntlet_verdict() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects%ROWTYPE;
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
BEGIN
  SELECT * INTO v_project FROM public.projects p WHERE p.id = NEW.project_id AND p.archived_at IS NULL;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NEW.status = 'PASSED' THEN
    INSERT INTO public.notifications (id, user_id, title, body, read, category, target_url, created_at)
    SELECT 'ntf_passed:' || NEW.id || ':' || NEW.head_sha || ':' || m.user_id, m.user_id,
           'Ready for review',
           'Pull request #' || NEW.pull_number || ' passed the Gauntlet in ' || v_project.name || '.',
           false, 'REVIEW', '/app/review', v_now
      FROM (
        SELECT v_project.owner_user_id AS user_id
        UNION
        SELECT pm.user_id FROM public.project_members pm
         WHERE pm.project_id = NEW.project_id AND pm.role IN ('OWNER', 'ADMIN', 'MAINTAINER')
        UNION
        SELECT om.user_id FROM public.org_members om
         WHERE om.organization_id = v_project.organization_id AND om.role IN ('ORG_OWNER', 'ORG_ADMIN')
      ) m
     WHERE public.user_can_open_project(v_project, m.user_id)
    ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO public.notifications (id, user_id, title, body, read, category, target_url, created_at)
    SELECT 'ntf_bounced:' || NEW.id || ':' || NEW.head_sha || ':' || i.user_id, i.user_id,
           'The Gauntlet bounced your pull request',
           'Pull request #' || NEW.pull_number || ' in ' || v_project.name || ' failed a check. '
             || CASE WHEN NEW.task_id IS NULL THEN 'The check on GitHub says which one.' ELSE 'The quest page says which one.' END,
           false, 'REVIEW',
           CASE WHEN NEW.task_id IS NULL THEN NULLIF(NEW.html_url, '')
                ELSE '/projects/' || v_project.slug || '/tasks/' || NEW.task_id END,
           v_now
      FROM public.source_control_identities i
     WHERE i.provider = 'github' AND i.provider_user_id = NEW.author_provider_user_id
       AND public.user_can_open_project(v_project, i.user_id)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_gauntlet_verdict() FROM PUBLIC, app_user, app_service;

CREATE TRIGGER gauntlet_pulls_notify
AFTER INSERT OR UPDATE ON public.gauntlet_pulls
FOR EACH ROW
WHEN (NEW.status IN ('PASSED', 'BOUNCED') AND NEW.pull_state = 'open' AND NOT NEW.draft
      AND (NEW.status = 'BOUNCED' OR NEW.task_id IS NOT NULL) AND NEW.evaluated_sha = NEW.head_sha)
EXECUTE FUNCTION public.notify_gauntlet_verdict();
