ALTER TABLE tasks
  ADD COLUMN claim jsonb NULL,
  ADD COLUMN model_requirement jsonb NULL;

-- A claimant may release their own claim even after leaving the project.
-- Keep task RLS unchanged; this function can only clear the caller's own claim.
CREATE FUNCTION public.release_task_claim_by_claimant(p_task_id text)
RETURNS SETOF public.tasks
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  claimed_task public.tasks;
BEGIN
  SELECT t.* INTO claimed_task
    FROM public.tasks t
   WHERE t.id = p_task_id
     AND t.claim ->> 'userId' = public.current_app_user()
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF claimed_task.status <> 'CLAIMED'
     OR claimed_task.claim ->> 'previousStatus' IS NULL
     OR claimed_task.claim ->> 'previousStatus' NOT IN ('BACKLOG', 'READY') THEN
    RAISE EXCEPTION 'Task is not claimed' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    UPDATE public.tasks
       SET status = claimed_task.claim ->> 'previousStatus', claim = NULL
     WHERE id = claimed_task.id
    RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.release_task_claim_by_claimant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_task_claim_by_claimant(text) TO app_user;

-- Review corrections: replace the full-row former-claimant endpoint, and guard
-- the new columns at the SQL boundary without changing the existing RLS policies.
DROP FUNCTION IF EXISTS public.release_task_claim_by_claimant(text);

CREATE OR REPLACE FUNCTION public.guard_task_claim_columns()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  claim_changed boolean;
  requirement_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    claim_changed := NEW.claim IS NOT NULL;
    requirement_changed := NEW.model_requirement IS NOT NULL;
  ELSE
    claim_changed := NEW.claim IS DISTINCT FROM OLD.claim;
    requirement_changed := NEW.model_requirement IS DISTINCT FROM OLD.model_requirement;
  END IF;
  -- Only trusted table-owner code (the guarded functions below) can write claims.
  -- An application-set GUC is deliberately not accepted as a mutation bypass.
  IF current_user::regrole <> (SELECT relowner FROM pg_class WHERE oid = TG_RELID) THEN
    IF claim_changed THEN
      RAISE EXCEPTION 'Use the guarded task claim functions' USING ERRCODE = '42501';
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
REVOKE ALL ON FUNCTION public.guard_task_claim_columns() FROM PUBLIC;
DROP TRIGGER IF EXISTS tasks_claim_columns_guard ON public.tasks;
CREATE TRIGGER tasks_claim_columns_guard
  BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.guard_task_claim_columns();

DROP FUNCTION IF EXISTS public.claim_task_guarded(text, text);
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
  RETURN QUERY UPDATE public.tasks
     SET status = 'CLAIMED', claim = jsonb_build_object(
       'userId', public.current_app_user(),
       'claimedAt', COALESCE(p_claimed_at, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint),
       'note', claim_note, 'previousStatus', claimed_task.status
     )
   WHERE id = p_task_id RETURNING *;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_task_guarded(text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_task_guarded(text, text, bigint) TO app_user;

CREATE OR REPLACE FUNCTION public.release_task_claim_guarded(p_task_id text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  claimed_task public.tasks;
  actor_role text;
  can_read boolean;
BEGIN
  IF public.current_app_user() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO claimed_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  can_read := public.can_read_project_content(claimed_task.project_id);
  IF NOT can_read AND claimed_task.claim ->> 'userId' IS DISTINCT FROM public.current_app_user() THEN
    RETURN NULL;
  END IF;
  IF claimed_task.status <> 'CLAIMED' OR claimed_task.claim IS NULL
     OR claimed_task.claim ->> 'previousStatus' IS NULL
     OR claimed_task.claim ->> 'previousStatus' NOT IN ('BACKLOG', 'READY') THEN
    RAISE EXCEPTION 'Task is not claimed' USING ERRCODE = '22023';
  END IF;
  IF claimed_task.claim ->> 'userId' IS DISTINCT FROM public.current_app_user() THEN
    SELECT role INTO actor_role FROM public.project_members
     WHERE project_id = claimed_task.project_id AND user_id = public.current_app_user()
     FOR SHARE;
    IF actor_role IS NULL OR actor_role NOT IN ('OWNER', 'ADMIN', 'MAINTAINER') THEN
      RAISE EXCEPTION 'Project task.create capability is required' USING ERRCODE = '42501';
    END IF;
  END IF;
  -- The task lock serializes claim/release, and conflicts with the foreign-key
  -- locks taken when inserting runs. DEFINER reads also see a former member's runs.
  IF EXISTS (
    SELECT 1 FROM public.runs WHERE task_id = p_task_id
     AND status NOT IN ('COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'LOST')
  ) OR EXISTS (
    SELECT 1 FROM public.leases l JOIN public.runs r ON r.id = l.run_id
     WHERE r.task_id = p_task_id AND l.claimed_at IS NULL AND l.revoked_at IS NULL
       AND l.expires_at > floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
  ) THEN
    RAISE EXCEPTION 'Task has active execution or an unused executable lease' USING ERRCODE = '22023';
  END IF;
  UPDATE public.tasks SET status = claimed_task.claim ->> 'previousStatus', claim = NULL
   WHERE id = p_task_id RETURNING * INTO claimed_task;
  IF can_read THEN RETURN to_jsonb(claimed_task); END IF;
  RETURN jsonb_build_object('id', claimed_task.id, 'status', claimed_task.status, 'claim', NULL, 'released', true);
END;
$$;
REVOKE ALL ON FUNCTION public.release_task_claim_guarded(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_task_claim_guarded(text) TO app_user;
