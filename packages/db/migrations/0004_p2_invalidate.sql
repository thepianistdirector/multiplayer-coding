-- WP-P2: TASK-02 invalidation must update pledges + unclaimed leases in the
-- same transaction. Direct UPDATE of leases under app_user RLS is pathologically
-- slow (policy joins runs + is_project_member). DEFINER keeps the write in-band
-- and fast; requireCap remains the authorization guard.

CREATE OR REPLACE FUNCTION invalidate_pledge_revision(
  p_pledge_id text,
  p_status text,
  p_revoked_at bigint
) RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE pledges SET status = p_status WHERE id = p_pledge_id;
  UPDATE leases
     SET revoked_at = p_revoked_at
   WHERE pledge_id = p_pledge_id
     AND claimed_at IS NULL;
END;
$$;

GRANT EXECUTE ON FUNCTION invalidate_pledge_revision(text, text, bigint) TO app_user;
