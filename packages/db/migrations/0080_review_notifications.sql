-- Gauntlet verdicts reach the people who act on them (#203 B4). Passed on the current head: every
-- maintainer of the project. Bounced on the current head: the author, when their GitHub account is linked
-- here and they can see the project. The notification id is built from the pull request, the head and the
-- person, so a re-run or a later update tells nobody twice.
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
      ) m
    ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO public.notifications (id, user_id, title, body, read, category, target_url, created_at)
    SELECT 'ntf_bounced:' || NEW.id || ':' || NEW.head_sha || ':' || i.user_id, i.user_id,
           'The Gauntlet bounced your pull request',
           'Pull request #' || NEW.pull_number || ' in ' || v_project.name || ' failed a check. The quest page says which one.',
           false, 'REVIEW', '/p/' || v_project.slug || '/tasks/' || NEW.task_id, v_now
      FROM public.source_control_identities i
     WHERE i.provider = 'github' AND i.provider_user_id = NEW.author_provider_user_id
       AND (v_project.visibility = 'PUBLIC' OR v_project.owner_user_id = i.user_id OR EXISTS (
         SELECT 1 FROM public.project_members pm WHERE pm.project_id = NEW.project_id AND pm.user_id = i.user_id))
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
      AND NEW.task_id IS NOT NULL AND NEW.evaluated_sha = NEW.head_sha)
EXECUTE FUNCTION public.notify_gauntlet_verdict();
