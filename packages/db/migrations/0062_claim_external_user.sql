-- Account creation for a provider user claims that user, so it serializes with a provider deletion.
-- Before this, the account insert took no lock and checked no end record: a Clerk user deleted
-- between the exchange's pre-check and the insert still got an account that kept their email.
-- Sessionless resolution (Clerk OAuth for MCP) has no provider session to claim, so this claims the
-- user alone: the same advisory key revoke_external_sessions takes for a user, and the same refusal.
CREATE FUNCTION public.claim_external_user(p_provider text, p_external_user_id text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF session_user <> 'app_service' OR p_provider IS DISTINCT FROM 'clerk'
     OR p_external_user_id IS NULL OR length(p_external_user_id) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'external user claim denied' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_provider || ':user:' || p_external_user_id, 0));
  IF EXISTS (SELECT 1 FROM public.external_session_ends e
             WHERE e.provider = p_provider AND e.kind = 'user' AND e.external_id = p_external_user_id) THEN
    RAISE EXCEPTION 'external user has ended' USING ERRCODE = '28000';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.claim_external_user(text, text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.claim_external_user(text, text) TO app_service;
