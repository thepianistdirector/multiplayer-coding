-- Local sessions are independent of Supabase tokens. A confirmed provider password
-- change must retire every local family and fence already-decided session issuance.
CREATE TABLE public.session_recovery_fences (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  invalidated_at bigint NOT NULL,
  invalidated_xid bigint NOT NULL
);
ALTER TABLE public.session_recovery_fences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_recovery_fences FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_recovery_fences FROM PUBLIC, app_user, app_service;

CREATE FUNCTION public.invalidate_sessions_after_password_recovery(p_user_id text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
BEGIN
  IF session_user <> 'app_service'
     OR p_user_id IS NULL
     OR p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'password recovery invalidation denied' USING ERRCODE = '42501';
  END IF;
  -- Same order as issuance, rotation and family revocation: user, sessions by id,
  -- then refresh rows. The user lock prevents a new family appearing in the gap.
  PERFORM 1 FROM public.users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user does not exist' USING ERRCODE = '23503';
  END IF;
  PERFORM 1 FROM public.sessions s WHERE s.user_id = p_user_id ORDER BY s.id FOR UPDATE;
  PERFORM 1 FROM public.refresh_tokens r
    JOIN public.sessions s ON s.id = r.session_id
    WHERE s.user_id = p_user_id ORDER BY r.id FOR UPDATE OF r;
  v_now := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  INSERT INTO public.session_recovery_fences(user_id, invalidated_at, invalidated_xid)
    VALUES (p_user_id, v_now, pg_current_xact_id()::text::bigint)
    ON CONFLICT (user_id) DO UPDATE SET
      invalidated_at = EXCLUDED.invalidated_at, invalidated_xid = EXCLUDED.invalidated_xid;
  UPDATE public.sessions SET revoked_at = COALESCE(revoked_at, v_now)
    WHERE user_id = p_user_id;
  UPDATE public.refresh_tokens r SET consumed_at = COALESCE(r.consumed_at, v_now)
    FROM public.sessions s WHERE s.id = r.session_id AND s.user_id = p_user_id;
END
$$;
REVOKE ALL ON FUNCTION public.invalidate_sessions_after_password_recovery(text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.invalidate_sessions_after_password_recovery(text) TO app_service;

CREATE OR REPLACE FUNCTION public.issue_session(
  p_id text,p_user_id text,p_token text,p_created_at bigint,p_expires_at bigint,
  p_ip text,p_user_agent text,p_decided_at bigint,p_refresh_id text,
  p_refresh_token_hash text,p_refresh_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
  v_transferred_at bigint;
  v_transferred_xid bigint;
  v_recovery public.session_recovery_fences%ROWTYPE;
BEGIN
  IF session_user <> 'app_service' OR p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'session issue denied' USING ERRCODE = '42501';
  END IF;
  SELECT u.transferred_at,u.transferred_xid INTO v_transferred_at,v_transferred_xid
    FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'user does not exist' USING ERRCODE='23503'; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF p_decided_at IS NULL OR p_decided_at>v_now
     OR (v_transferred_at IS NOT NULL AND v_transferred_at>=p_decided_at
         AND (v_transferred_xid IS NULL
              OR v_transferred_xid<>pg_catalog.pg_current_xact_id()::text::bigint)) THEN
    RAISE EXCEPTION 'authorization predates an account transfer' USING ERRCODE='40001';
  END IF;
  SELECT * INTO v_recovery FROM public.session_recovery_fences WHERE user_id = p_user_id;
  IF FOUND AND v_recovery.invalidated_at >= p_decided_at
     AND v_recovery.invalidated_xid <> pg_current_xact_id()::text::bigint THEN
    RAISE EXCEPTION 'authorization predates password recovery' USING ERRCODE = '40001';
  END IF;
  INSERT INTO public.sessions(
    id,user_id,token,created_at,expires_at,revoked_at,last_used_at,
    reauthenticated_at,ip,user_agent
  ) VALUES (p_id,p_user_id,p_token,v_now,v_now+604800000,NULL,NULL,NULL,p_ip,p_user_agent);
  INSERT INTO public.refresh_tokens(id,session_id,token_hash,created_at,expires_at,consumed_at)
  VALUES(p_refresh_id,p_id,p_refresh_token_hash,v_now,v_now+2592000000,NULL);
END
$$;
REVOKE ALL ON FUNCTION public.issue_session(text,text,text,bigint,bigint,text,text,bigint,text,text,bigint)
  FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.issue_session(text,text,text,bigint,bigint,text,text,bigint,text,text,bigint)
  TO app_service;
