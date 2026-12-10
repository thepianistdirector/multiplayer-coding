-- Claims end (#203 B3). A claim lasts 48 hours, longer while its holder has a pull request for the quest that is
-- open or merged. One person holds at most three claims in a project. A maintainer can mark a quest done with the
-- pull request that merged it.
ALTER TABLE public.tasks ADD COLUMN completion jsonb NULL;

-- 0033's column guard, now covering the completion record too: only the guarded functions write it.
CREATE OR REPLACE FUNCTION public.guard_task_claim_columns()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  claim_changed boolean;
  requirement_changed boolean;
  completion_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    claim_changed := NEW.claim IS NOT NULL;
    requirement_changed := NEW.model_requirement IS NOT NULL;
    completion_changed := NEW.completion IS NOT NULL;
  ELSE
    claim_changed := NEW.claim IS DISTINCT FROM OLD.claim;
    requirement_changed := NEW.model_requirement IS DISTINCT FROM OLD.model_requirement;
    completion_changed := NEW.completion IS DISTINCT FROM OLD.completion;
  END IF;
  -- Only trusted table-owner code (the guarded functions) can write claims and completions.
  -- An application-set GUC is deliberately not accepted as a mutation bypass.
  IF current_user::regrole <> (SELECT relowner FROM pg_class WHERE oid = TG_RELID) THEN
    IF claim_changed THEN
      RAISE EXCEPTION 'Use the guarded task claim functions' USING ERRCODE = '42501';
    END IF;
    IF completion_changed THEN
      RAISE EXCEPTION 'Use mark_quest_done_guarded' USING ERRCODE = '42501';
    END IF;
    -- These are the project roles with task.create, matching the domain mapping
    -- and the OWNER / ADMIN / MAINTAINER predicates in existing governance SQL.
    IF requirement_changed AND NOT EXISTS (
      SELECT 1 FROM public.project_members
       WHERE project_id = NEW.project_id AND user_id = public.current_app_user()
         AND role IN ('OWNER', 'ADMIN', 'MAINTAINER')
    ) THEN
      RAISE EXCEPTION 'Project task.create capability is required' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.task_claim_expired(p_task public.tasks, p_now bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p_task.status = 'CLAIMED' AND p_task.claim IS NOT NULL
     AND COALESCE(p_task.claim ->> 'previousStatus' IN ('BACKLOG', 'READY'), false)
     AND (p_task.claim ->> 'claimedAt')::bigint + 172800000 <= p_now
     -- Only the holder's own pull request keeps it. A merged one counts, so finished work is not offered again.
     AND NOT EXISTS (
       SELECT 1 FROM public.gauntlet_pulls g
         JOIN public.source_control_identities i
           ON i.provider = g.provider AND i.provider_user_id = g.author_provider_user_id
        WHERE g.task_id = p_task.id AND g.pull_state IN ('open', 'merged') AND i.user_id = p_task.claim ->> 'userId'
     )
$$;
REVOKE ALL ON FUNCTION public.task_claim_expired(public.tasks, bigint) FROM PUBLIC;

-- The periodic sweep. The caller passes the time so the rule can be tested without waiting two days.
CREATE FUNCTION public.release_expired_claims(p_now bigint) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  released integer;
BEGIN
  WITH ended AS (
    SELECT t.id FROM public.tasks t
     WHERE t.status = 'CLAIMED' AND public.task_claim_expired(t, p_now)
     FOR UPDATE SKIP LOCKED
  )
  UPDATE public.tasks t SET status = t.claim ->> 'previousStatus', claim = NULL FROM ended WHERE t.id = ended.id;
  GET DIAGNOSTICS released = ROW_COUNT;
  RETURN released;
END $$;
REVOKE ALL ON FUNCTION public.release_expired_claims(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_expired_claims(bigint) TO app_service;

-- 0033's claim, now giving way to an ended claim and counting the claimant's open ones.
CREATE OR REPLACE FUNCTION public.claim_task_guarded(
  p_task_id text, p_note text DEFAULT NULL, p_claimed_at bigint DEFAULT NULL
)
RETURNS SETOF public.tasks
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  claimed_task public.tasks;
  actor_role text;
  claim_note text := NULLIF(btrim(p_note, E' \t\n\r\f' || chr(11)), '');
  v_now bigint := COALESCE(p_claimed_at, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint);
BEGIN
  SELECT * INTO claimed_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_read_project_content(claimed_task.project_id) THEN
    RETURN;
  END IF;
  SELECT role INTO actor_role FROM public.project_members
   WHERE project_id = claimed_task.project_id AND user_id = public.current_app_user()
   FOR SHARE;
  IF actor_role IS NULL OR actor_role NOT IN ('OWNER', 'ADMIN', 'MAINTAINER', 'REVIEWER', 'BUILDER', 'MEMBER') THEN
    RAISE EXCEPTION 'Project channel.write capability is required' USING ERRCODE = '42501';
  END IF;
  IF public.task_claim_expired(claimed_task, v_now) THEN
    UPDATE public.tasks SET status = claimed_task.claim ->> 'previousStatus', claim = NULL
     WHERE id = p_task_id RETURNING * INTO claimed_task;
  END IF;
  IF claimed_task.status = 'CLAIMED' AND claimed_task.claim ->> 'userId' = public.current_app_user() THEN
    RETURN NEXT claimed_task;
    RETURN;
  END IF;
  IF claimed_task.claim IS NOT NULL OR claimed_task.status NOT IN ('BACKLOG', 'READY') THEN
    RAISE EXCEPTION 'Task cannot be claimed in its current state' USING ERRCODE = '22023';
  END IF;
  IF length(claim_note) > 280 THEN
    RAISE EXCEPTION 'Task note must contain at most 280 characters' USING ERRCODE = '22001';
  END IF;
  -- One person's claims in a project are counted and added one at a time, so two at once cannot both be the third.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('claim:' || claimed_task.project_id || ':' || public.current_app_user(), 0)
  );
  IF (SELECT count(*) FROM public.tasks t
       WHERE t.project_id = claimed_task.project_id AND t.status = 'CLAIMED'
         AND t.claim ->> 'userId' = public.current_app_user()
         AND NOT public.task_claim_expired(t, v_now)) >= 3 THEN
    RAISE EXCEPTION 'Claim limit reached' USING ERRCODE = '54000';
  END IF;
  RETURN QUERY UPDATE public.tasks
     SET status = 'CLAIMED', claim = jsonb_build_object(
       'userId', public.current_app_user(), 'claimedAt', v_now,
       'note', claim_note, 'previousStatus', claimed_task.status
     )
   WHERE id = p_task_id RETURNING *;
END;
$$;

-- For work merged without a green Gauntlet check: a done quest unlocks the quests that wait for it.
CREATE FUNCTION public.mark_quest_done_guarded(p_task_id text, p_pull_number integer, p_now bigint)
RETURNS SETOF public.tasks
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_task public.tasks;
  v_state text;
BEGIN
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_read_project_content(v_task.project_id) THEN
    RETURN;
  END IF;
  IF NOT COALESCE(public.can_manage_task_publication(v_task.project_id), false) THEN
    RAISE EXCEPTION 'Project task.create capability is required' USING ERRCODE = '42501';
  END IF;
  IF v_task.status = 'DONE' THEN
    RETURN NEXT v_task;
    RETURN;
  END IF;
  SELECT state INTO v_state FROM public.task_publication_entries WHERE task_id = v_task.id;
  IF v_task.status = 'CANCELLED' OR v_task.supersession IS NOT NULL
     OR COALESCE(v_state, 'LEGACY_UNREVIEWED') NOT IN ('PUBLISHED', 'LEGACY_UNREVIEWED') THEN
    RAISE EXCEPTION 'Only an open published quest can be marked done' USING ERRCODE = '22023';
  END IF;
  IF p_pull_number IS NULL OR p_pull_number < 1 THEN
    RAISE EXCEPTION 'A pull request number is required' USING ERRCODE = '22001';
  END IF;
  RETURN QUERY UPDATE public.tasks
     SET status = 'DONE', claim = NULL,
         completion = jsonb_build_object('pullNumber', p_pull_number, 'markedBy', public.current_app_user(), 'markedAt', p_now)
   WHERE id = p_task_id RETURNING *;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_quest_done_guarded(text, integer, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_quest_done_guarded(text, integer, bigint) TO app_user;
