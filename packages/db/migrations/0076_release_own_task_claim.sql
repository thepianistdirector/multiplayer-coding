-- Releases the caller's own plain claim from the public quest page (TD-203). The holder check runs under the task's
-- row lock, so a claim someone else made in between is never released, even when the caller is a maintainer: this
-- function has no maintainer override. A former member who still holds a public quest's claim may release it, as the
-- guarded release (0033) allows. Answers false, changing nothing, when the caller holds no plain claim; an active run
-- or unused lease still raises from the guarded release in the same transaction.
CREATE FUNCTION public.release_own_task_claim_guarded(p_task_id text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_task public.tasks;
BEGIN
  IF public.current_app_user() IS NULL THEN RETURN false; END IF;
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND OR v_task.status <> 'CLAIMED' OR v_task.claim IS NULL
     OR v_task.claim ->> 'userId' IS DISTINCT FROM public.current_app_user() THEN
    RETURN false;
  END IF;
  -- The caller is the holder under the lock just taken, so the guarded release takes its holder branch.
  PERFORM public.release_task_claim_guarded(p_task_id);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.release_own_task_claim_guarded(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_own_task_claim_guarded(text) TO app_user;
