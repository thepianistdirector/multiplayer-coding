-- WP-P3: runner-protocol lookups + append-only / single-use backstops.
-- App-layer DomainError remains the primary guard. RLS is unchanged.
--
-- claimLease / appendRunEvent / markRunRunning / checkpointRun /
-- blockProviderLimit / completeSimulatedRun have no userId. Personal
-- runners are invisible to an empty GUC, so SECURITY DEFINER lookups
-- resolve the row; execution.ts then set_config's a project member
-- before writes.
--
-- Lease single-use: guarded UPDATE (claimed_at IS NULL) in execution.ts
-- plus a trigger that rejects changing a non-null claimed_at.
-- run_events: unique (run_id, seq) already exists; UPDATE/DELETE denied.

CREATE OR REPLACE FUNCTION lookup_runner_by_id(p_id text)
RETURNS SETOF runners
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM runners WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_lease_by_token_hash(p_token_hash text, p_runner_id text)
RETURNS SETOF leases
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM leases WHERE token_hash = p_token_hash AND runner_id = p_runner_id
$$;

CREATE OR REPLACE FUNCTION lookup_run_by_id(p_id text)
RETURNS SETOF runs
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM runs WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_pledge_by_id(p_id text)
RETURNS SETOF pledges
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM pledges WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_task_by_id(p_id text)
RETURNS SETOF tasks
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM tasks WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_pull_by_id(p_id text)
RETURNS SETOF pulls
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM pulls WHERE id = p_id
$$;

GRANT EXECUTE ON FUNCTION lookup_runner_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_lease_by_token_hash(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_run_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_pledge_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_task_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_pull_by_id(text) TO app_user;

CREATE OR REPLACE FUNCTION prevent_lease_reclaim()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.claimed_at IS NOT NULL AND NEW.claimed_at IS DISTINCT FROM OLD.claimed_at THEN
    RAISE EXCEPTION 'lease already claimed'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS leases_no_reclaim ON leases;
CREATE TRIGGER leases_no_reclaim
  BEFORE UPDATE ON leases
  FOR EACH ROW EXECUTE FUNCTION prevent_lease_reclaim();

CREATE OR REPLACE FUNCTION deny_run_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'run_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS run_events_no_update ON run_events;
CREATE TRIGGER run_events_no_update
  BEFORE UPDATE OR DELETE ON run_events
  FOR EACH ROW EXECUTE FUNCTION deny_run_event_mutation();

REVOKE UPDATE, DELETE ON run_events FROM app_user;
