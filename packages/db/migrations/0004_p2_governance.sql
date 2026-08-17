-- WP-P2: Governance port support.
-- App-layer DomainError / requireCap remain the primary guard.
--
-- 1. SECURITY DEFINER lookups so mutations keyed by channel/proposal/task/slot
--    id can load a hidden private-project row and raise PRIVATE_PROJECT via
--    requireView, matching in-memory MultiplayerApp (not RLS NOT_FOUND).
-- 2. Unique (channel_id, nonce) so postMessage idempotency holds under races.
-- 3. lock_project_build_slot_quota: SLOT-03 serialization — FOR UPDATE the
--    project row and all of its build_slots, then return the quota-consuming
--    count. Bypass RLS so the count cannot undercount.

CREATE OR REPLACE FUNCTION lookup_channel_by_id(p_id text)
RETURNS SETOF channels
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM channels WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lookup_proposal_by_id(p_id text)
RETURNS SETOF proposals
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM proposals WHERE id = p_id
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

CREATE OR REPLACE FUNCTION lookup_build_slot_by_id(p_id text)
RETURNS SETOF build_slots
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM build_slots WHERE id = p_id
$$;

CREATE OR REPLACE FUNCTION lock_project_build_slot_quota(p_project_id text)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  PERFORM 1 FROM projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM build_slots WHERE project_id = p_project_id FOR UPDATE;
  SELECT count(*)::integer INTO n
  FROM build_slots
  WHERE project_id = p_project_id
    AND status IN ('ACTIVE', 'PAUSED', 'IN_REVIEW');
  RETURN n;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS messages_channel_nonce_idx ON messages (channel_id, nonce);

GRANT EXECUTE ON FUNCTION lookup_channel_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_proposal_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_task_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_build_slot_by_id(text) TO app_user;
GRANT EXECUTE ON FUNCTION lock_project_build_slot_quota(text) TO app_user;
