-- Round-17 passes 5-6: credential, clock, admission, and notification authority.

-- OAuth state contains the PKCE verifier and pre-auth session binding. Both mint
-- and consume are service operations; an app_user connection never receives the row.
CREATE OR REPLACE FUNCTION public.insert_oauth_state(
  p_id text, p_state_hash text, p_provider text, p_purpose text, p_session_id text,
  p_redirect_to text, p_code_verifier text, p_created_at bigint, p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth state minting requires app_service' USING ERRCODE = '42501';
  END IF;
  IF p_session_id IS NOT NULL THEN
    PERFORM 1 FROM public.sessions s WHERE s.id=p_session_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'oauth state session is not live' USING ERRCODE='42501';
    END IF;
  END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF p_session_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.sessions s WHERE s.id=p_session_id
      AND s.revoked_at IS NULL AND s.expires_at>v_now
  ) THEN
    RAISE EXCEPTION 'oauth state session is not live' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.oauth_states(
    id,state_hash,provider,purpose,session_id,redirect_to,code_verifier,
    created_at,expires_at,consumed_at
  ) VALUES (
    p_id,p_state_hash,p_provider,p_purpose,p_session_id,p_redirect_to,p_code_verifier,
    v_now,v_now + 600000,NULL
  );
END
$$;


CREATE OR REPLACE FUNCTION public.consume_oauth_state(p_state_hash text, p_now bigint)
RETURNS TABLE (
  id text, state_hash text, provider text, purpose text, session_id text,
  redirect_to text, code_verifier text, created_at bigint, expires_at bigint,
  consumed_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_state public.oauth_states%ROWTYPE;
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth state consumption requires app_service' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_state FROM public.oauth_states os
   WHERE os.state_hash = p_state_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF v_state.consumed_at IS NOT NULL OR v_state.expires_at <= v_now THEN RETURN; END IF;
  RETURN QUERY
    UPDATE public.oauth_states os SET consumed_at = v_now
     WHERE os.id = v_state.id AND os.consumed_at IS NULL AND os.expires_at > v_now
    RETURNING os.id,os.state_hash,os.provider,os.purpose,os.session_id,
              os.redirect_to,os.code_verifier,os.created_at,os.expires_at,os.consumed_at;
END
$$;

REVOKE SELECT ON TABLE public.oauth_states FROM app_user;
REVOKE ALL ON FUNCTION public.insert_oauth_state(
  text,text,text,text,text,text,text,bigint,bigint
) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.insert_oauth_state(
  text,text,text,text,text,text,text,bigint,bigint
) TO app_service;
REVOKE ALL ON FUNCTION public.consume_oauth_state(text,bigint) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.consume_oauth_state(text,bigint) TO app_service;

CREATE OR REPLACE FUNCTION public.mark_email_sent(p_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'email delivery confirmation requires app_service' USING ERRCODE = '42501';
  END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  UPDATE public.emails e SET sent_at = v_now WHERE e.id = p_id AND e.sent_at IS NULL;
  RETURN FOUND;
END
$$;
REVOKE UPDATE ON TABLE public.emails FROM app_service;
REVOKE ALL ON FUNCTION public.mark_email_sent(text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.mark_email_sent(text) TO app_service;

-- Existing compatibility inputs remain in the signature but cannot choose a
-- durable security timestamp. The email key is locked before the clock sample.
CREATE OR REPLACE FUNCTION public.insert_unclaimed_user(
  p_id text, p_email text, p_username text, p_display_name text,
  p_password_hash text, p_bio text, p_locale text, p_created_at bigint,
  p_email_verified_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'unclaimed user creation requires app_service' USING ERRCODE = '42501';
  END IF;
  PERFORM public.lock_email_key(p_email);
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  INSERT INTO public.users(
    id,email,username,display_name,password_hash,bio,locale,is_platform_admin,
    is_jam_host,created_at,username_claimed_at,email_verified_at
  ) VALUES (
    p_id,pg_catalog.lower(p_email),p_username,p_display_name,p_password_hash,p_bio,
    p_locale,false,false,v_now,NULL,
    CASE WHEN p_email_verified_at IS NULL THEN NULL ELSE v_now END
  );
END
$$;
REVOKE ALL ON FUNCTION public.insert_unclaimed_user(
  text,text,text,text,text,text,text,bigint,bigint
) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.insert_unclaimed_user(
  text,text,text,text,text,text,text,bigint,bigint
) TO app_service;

CREATE OR REPLACE FUNCTION public.consume_magic_link_token(p_token_hash text, p_now bigint)
RETURNS TABLE (
  id text, email text, user_id text, purpose text, session_id text, redirect_to text,
  token_hash text, created_at bigint, expires_at bigint, consumed_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_link public.magic_link_tokens%ROWTYPE;
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'magic link consumption requires app_service' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.magic_link_tokens m
   WHERE m.token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF v_link.consumed_at IS NOT NULL OR v_link.expires_at <= v_now THEN RETURN; END IF;
  RETURN QUERY
    UPDATE public.magic_link_tokens m SET consumed_at = v_now
     WHERE m.id = v_link.id AND m.consumed_at IS NULL AND m.expires_at > v_now
    RETURNING m.id,m.email,m.user_id,m.purpose,m.session_id,m.redirect_to,
              m.token_hash,m.created_at,m.expires_at,m.consumed_at;
END
$$;
REVOKE ALL ON FUNCTION public.consume_magic_link_token(text,bigint) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.consume_magic_link_token(text,bigint) TO app_service;

CREATE OR REPLACE FUNCTION public.insert_magic_link_token(
  p_id text,p_email text,p_user_id text,p_purpose text,p_session_id text,
  p_redirect_to text,p_token_hash text,p_created_at bigint,p_expires_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint;
BEGIN
  IF session_user<>'app_service' THEN
    RAISE EXCEPTION 'magic link minting requires app_service' USING ERRCODE='42501';
  END IF;
  IF p_session_id IS NOT NULL THEN
    PERFORM 1 FROM public.sessions s WHERE s.id=p_session_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'magic link session is not live' USING ERRCODE='42501';
    END IF;
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF p_session_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.sessions s WHERE s.id=p_session_id
      AND s.revoked_at IS NULL AND s.expires_at>v_now
  ) THEN
    RAISE EXCEPTION 'magic link session is not live' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.magic_link_tokens(
    id,email,user_id,purpose,session_id,redirect_to,token_hash,
    created_at,expires_at,consumed_at
  ) VALUES(
    p_id,pg_catalog.lower(p_email),p_user_id,p_purpose,p_session_id,p_redirect_to,
    p_token_hash,v_now,v_now+900000,NULL
  );
END
$$;
REVOKE ALL ON FUNCTION public.insert_magic_link_token(
  text,text,text,text,text,text,text,bigint,bigint
) FROM PUBLIC,app_user;
GRANT EXECUTE ON FUNCTION public.insert_magic_link_token(
  text,text,text,text,text,text,text,bigint,bigint
) TO app_service;

CREATE OR REPLACE FUNCTION public.mark_email_verified(p_user_id text,p_at bigint)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint;
BEGIN
  IF session_user<>'app_service' THEN
    RAISE EXCEPTION 'email verification requires app_service' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  UPDATE public.users u SET email_verified_at=COALESCE(u.email_verified_at,v_now)
   WHERE u.id=p_user_id;
END
$$;

CREATE OR REPLACE FUNCTION public.adopt_user_email(p_user_id text,p_email text,p_at bigint)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_current text;
  v_adopted text;
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'adopting an address requires app_service' USING ERRCODE='42501';
  END IF;
  IF pg_catalog.lower(p_email) LIKE '%@placeholder.invalid' THEN RETURN false; END IF;
  PERFORM public.lock_email_key(p_email);
  SELECT u.email INTO v_current FROM public.users u WHERE u.id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_current NOT LIKE '%@placeholder.invalid'
     OR pg_catalog.lower(v_current)=pg_catalog.lower(p_email)
     OR EXISTS (
       SELECT 1 FROM public.users u
        WHERE pg_catalog.lower(u.email)=pg_catalog.lower(p_email) AND u.id<>p_user_id
     ) THEN RETURN false; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  UPDATE public.users u SET email=pg_catalog.lower(p_email) WHERE u.id=p_user_id
   RETURNING u.email INTO v_adopted;
  IF v_adopted IS NULL THEN RETURN false; END IF;
  UPDATE public.users u SET email_verified_at=v_now WHERE u.id=p_user_id;
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END
$$;

CREATE OR REPLACE FUNCTION public.claim_unverified_account(
  p_user_id text,p_at bigint,p_dead_password_hash text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_claimed text;
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'claiming an account requires app_service' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=p_user_id ORDER BY s.id FOR UPDATE;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  UPDATE public.users u
     SET email_verified_at=v_now,password_hash=p_dead_password_hash,username_claimed_at=NULL,
         display_name=u.username,bio=u.username || ' on MULTIPLAYER',transferred_at=v_now,
         transferred_xid=pg_catalog.pg_current_xact_id()::text::bigint
   WHERE u.id=p_user_id AND u.email_verified_at IS NULL RETURNING u.id INTO v_claimed;
  IF v_claimed IS NULL THEN RETURN false; END IF;
  UPDATE public.sessions s SET revoked_at=v_now
   WHERE s.user_id=p_user_id AND s.revoked_at IS NULL;
  UPDATE public.refresh_tokens r SET consumed_at=v_now FROM public.sessions s
   WHERE r.session_id=s.id AND s.user_id=p_user_id AND r.consumed_at IS NULL;
  DELETE FROM public.oauth_identities o WHERE o.user_id=p_user_id;
  RETURN true;
END
$$;

-- Session-family transitions use one lock order: user, every session in id
-- order, then the authoritative clock sample and final bearer/state recheck.
CREATE OR REPLACE FUNCTION public.touch_session(p_token_hash text, p_at bigint)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_id text;
  v_now bigint;
BEGIN
  SELECT s.id INTO v_id FROM public.sessions s WHERE s.token=p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  UPDATE public.sessions s SET last_used_at=v_now
   WHERE s.id=v_id AND s.revoked_at IS NULL AND s.expires_at>v_now
     AND (s.last_used_at IS NULL OR v_now-s.last_used_at>=60000);
END
$$;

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
BEGIN
  IF session_user <> 'app_service' OR p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'session issue denied' USING ERRCODE='42501';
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
  INSERT INTO public.sessions(
    id,user_id,token,created_at,expires_at,revoked_at,last_used_at,
    reauthenticated_at,ip,user_agent
  ) VALUES (p_id,p_user_id,p_token,v_now,v_now+604800000,NULL,NULL,NULL,p_ip,p_user_agent);
  INSERT INTO public.refresh_tokens(id,session_id,token_hash,created_at,expires_at,consumed_at)
  VALUES(p_refresh_id,p_id,p_refresh_token_hash,v_now,v_now+2592000000,NULL);
END
$$;

CREATE OR REPLACE FUNCTION public.revoke_session_guarded(
  p_current_token_hash text,p_target_session_id text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id text;
  v_current public.sessions%ROWTYPE;
  v_target_user text;
  v_now bigint;
BEGIN
  SELECT s.user_id INTO v_user_id FROM public.sessions s WHERE s.token=p_current_token_hash;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.users u WHERE u.id=v_user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=v_user_id ORDER BY s.id FOR UPDATE;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  SELECT * INTO v_current FROM public.sessions s
   WHERE s.token=p_current_token_hash AND s.user_id=v_user_id
     AND s.revoked_at IS NULL AND s.expires_at>v_now;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT s.user_id INTO v_target_user FROM public.sessions s
   WHERE s.id=p_target_session_id AND s.revoked_at IS NULL;
  IF NOT FOUND OR v_target_user IS DISTINCT FROM v_user_id THEN RETURN false; END IF;
  IF p_target_session_id<>v_current.id
     AND (v_current.reauthenticated_at IS NULL
          OR v_current.reauthenticated_at<=v_now-600000) THEN
    RAISE EXCEPTION 'recent reauthentication required' USING ERRCODE='42501';
  END IF;
  UPDATE public.sessions s SET revoked_at=v_now
   WHERE s.id=p_target_session_id AND s.revoked_at IS NULL;
  UPDATE public.refresh_tokens r SET consumed_at=v_now
   WHERE r.session_id=p_target_session_id AND r.consumed_at IS NULL;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION public.revoke_other_sessions_guarded(p_current_token_hash text)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id text;
  v_current public.sessions%ROWTYPE;
  v_ids text[];
  v_count integer:=0;
  v_now bigint;
BEGIN
  SELECT s.user_id INTO v_user_id FROM public.sessions s WHERE s.token=p_current_token_hash;
  IF NOT FOUND THEN RETURN -1; END IF;
  PERFORM 1 FROM public.users u WHERE u.id=v_user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=v_user_id ORDER BY s.id FOR UPDATE;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  SELECT * INTO v_current FROM public.sessions s
   WHERE s.token=p_current_token_hash AND s.user_id=v_user_id
     AND s.revoked_at IS NULL AND s.expires_at>v_now;
  IF NOT FOUND THEN RETURN -1; END IF;
  IF v_current.reauthenticated_at IS NULL OR v_current.reauthenticated_at<=v_now-600000 THEN
    RAISE EXCEPTION 'recent reauthentication required' USING ERRCODE='42501';
  END IF;
  WITH revoked AS (
    UPDATE public.sessions s SET revoked_at=v_now
     WHERE s.user_id=v_user_id AND s.id<>v_current.id
       AND s.revoked_at IS NULL AND s.expires_at>v_now RETURNING s.id
  ) SELECT pg_catalog.array_agg(id),pg_catalog.count(*)::integer INTO v_ids,v_count FROM revoked;
  IF v_count>0 THEN
    UPDATE public.refresh_tokens r SET consumed_at=v_now
     WHERE r.session_id=ANY(v_ids) AND r.consumed_at IS NULL;
  END IF;
  UPDATE public.refresh_tokens r SET consumed_at=v_now
   WHERE r.consumed_at IS NULL AND EXISTS (
     SELECT 1 FROM public.sessions s WHERE s.id=r.session_id AND s.user_id=v_user_id
       AND s.id<>v_current.id AND (s.revoked_at IS NOT NULL OR s.expires_at<=v_now)
   );
  RETURN v_count;
END
$$;

CREATE OR REPLACE FUNCTION public.rotate_refresh_token(
  p_presented_hash text,p_next_session_hash text,p_next_refresh_id text,
  p_next_refresh_hash text
) RETURNS TABLE(outcome text,user_id text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_refresh public.refresh_tokens%ROWTYPE;
  v_session public.sessions%ROWTYPE;
  v_session_id text;
  v_user_id text;
  v_now bigint;
BEGIN
  SELECT rt.session_id INTO v_session_id FROM public.refresh_tokens rt
   WHERE rt.token_hash=p_presented_hash;
  IF NOT FOUND THEN outcome:='INVALID';user_id:=NULL;RETURN NEXT;RETURN;END IF;
  SELECT s.user_id INTO v_user_id FROM public.sessions s WHERE s.id=v_session_id;
  IF NOT FOUND THEN outcome:='INVALID';user_id:=NULL;RETURN NEXT;RETURN;END IF;
  PERFORM 1 FROM public.users u WHERE u.id=v_user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=v_user_id ORDER BY s.id FOR UPDATE;
  SELECT * INTO v_refresh FROM public.refresh_tokens rt
   WHERE rt.token_hash=p_presented_hash FOR UPDATE;
  IF NOT FOUND THEN outcome:='INVALID';user_id:=NULL;RETURN NEXT;RETURN;END IF;
  SELECT * INTO v_session FROM public.sessions s WHERE s.id=v_refresh.session_id;
  IF NOT FOUND OR v_session.user_id IS DISTINCT FROM v_user_id THEN
    outcome:='INVALID';user_id:=NULL;RETURN NEXT;RETURN;
  END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  user_id:=v_user_id;
  IF v_refresh.consumed_at IS NOT NULL THEN
    IF v_now-v_refresh.consumed_at>10000 THEN
      UPDATE public.sessions s SET revoked_at=v_now
       WHERE s.id=v_session.id AND s.revoked_at IS NULL;
      UPDATE public.refresh_tokens r SET consumed_at=v_now
       WHERE r.session_id=v_session.id AND r.consumed_at IS NULL;
      outcome:='REUSED';
    ELSE outcome:='GRACE'; END IF;
    RETURN NEXT;RETURN;
  END IF;
  IF v_refresh.expires_at<=v_now OR v_session.revoked_at IS NOT NULL
     OR v_session.expires_at<=v_now THEN outcome:='INVALID';RETURN NEXT;RETURN;END IF;
  UPDATE public.refresh_tokens r SET consumed_at=v_now WHERE r.id=v_refresh.id;
  UPDATE public.sessions s SET token=p_next_session_hash,expires_at=v_now+604800000
   WHERE s.id=v_session.id;
  INSERT INTO public.refresh_tokens(id,session_id,token_hash,created_at,expires_at,consumed_at)
  VALUES(p_next_refresh_id,v_session.id,p_next_refresh_hash,v_now,v_now+2592000000,NULL);
  outcome:='ROTATED';RETURN NEXT;
END
$$;

DROP FUNCTION IF EXISTS public.consume_refresh_token(text,bigint);

CREATE OR REPLACE FUNCTION public.stamp_session_reauth_by_bearer(p_token_hash text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_id text;
  v_user_id text;
  v_now bigint;
BEGIN
  IF session_user<>'app_service' THEN
    RAISE EXCEPTION 'service reauth required' USING ERRCODE='42501';
  END IF;
  SELECT s.id,s.user_id INTO v_id,v_user_id FROM public.sessions s WHERE s.token=p_token_hash;
  IF NOT FOUND OR v_user_id IS DISTINCT FROM public.current_app_user() THEN RETURN false;END IF;
  PERFORM 1 FROM public.users u WHERE u.id=v_user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=v_user_id ORDER BY s.id FOR UPDATE;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  UPDATE public.sessions s SET reauthenticated_at=v_now
   WHERE s.id=v_id AND s.token=p_token_hash AND s.user_id=v_user_id
     AND s.revoked_at IS NULL AND s.expires_at>v_now;
  RETURN FOUND;
END
$$;

CREATE OR REPLACE FUNCTION public.stamp_session_reauth_service(p_session_id text,p_user_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint;
BEGIN
  IF session_user<>'app_service' THEN
    RAISE EXCEPTION 'service reauth required' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=p_user_id ORDER BY s.id FOR UPDATE;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  UPDATE public.sessions s SET reauthenticated_at=v_now
   WHERE s.id=p_session_id AND s.user_id=p_user_id
     AND s.revoked_at IS NULL AND s.expires_at>v_now;
  RETURN FOUND;
END
$$;

REVOKE ALL ON FUNCTION public.issue_session(
  text,text,text,bigint,bigint,text,text,bigint,text,text,bigint
) FROM PUBLIC,app_user;
GRANT EXECUTE ON FUNCTION public.issue_session(
  text,text,text,bigint,bigint,text,text,bigint,text,text,bigint
) TO app_service;

-- Every row present at this one-time boundary contains a legacy raw bearer. Earlier
-- migrations never stored digests and raw tokens were unconstrained, so even a
-- 64-character lowercase hex value must be hashed. All definitions below this point
-- write digests and must not be followed by another bulk conversion.
UPDATE public.invites i
   SET token=pg_catalog.encode(public.digest(pg_catalog.convert_to(i.token,'UTF8'),'sha256'),'hex');

DROP FUNCTION IF EXISTS public.mint_project_invite(
  text,text,text,text,text,text,bigint,bigint
);
CREATE FUNCTION public.mint_project_invite(
  p_id text,p_project_id text,p_email text,p_role text,p_token text,
  p_actor_id text,p_created_at bigint,p_expires_at bigint
) RETURNS TABLE(
  out_id text,out_project_id text,out_email text,out_role text,out_token text,
  out_created_at bigint,out_created_by_user_id text,out_expires_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects%ROWTYPE;
  v_now bigint;
  v_invite public.invites%ROWTYPE;
  v_recipient text;
BEGIN
  SELECT * INTO v_project FROM public.projects p WHERE p.id=p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status='ARCHIVED'
     OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id,p_actor_id)
     OR p_role NOT IN ('ADMIN','MAINTAINER','REVIEWER','BUILDER','MEMBER','OBSERVER','SPONSOR')
     OR (p_role IN ('ADMIN','MAINTAINER','REVIEWER','BUILDER')
         AND NOT public.can_manage_project_members(p_project_id,p_actor_id))
     OR (p_role='SPONSOR' AND NOT EXISTS(
       SELECT 1 FROM public.projects p WHERE p.id=p_project_id AND (
         p.owner_user_id=p_actor_id OR EXISTS(
           SELECT 1 FROM public.org_members om WHERE om.organization_id=p.organization_id
             AND om.user_id=p_actor_id AND om.role IN ('ORG_OWNER','ORG_BILLING_ADMIN')
         )
       )
     )) THEN
    RAISE EXCEPTION 'invite mint denied' USING ERRCODE='42501';
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.invites(
    id,project_id,email,role,token,created_at,created_by_user_id,
    expires_at,accepted_at,accepted_by_user_id,revoked_at
  ) VALUES(
    p_id,p_project_id,pg_catalog.lower(p_email),p_role,
    pg_catalog.encode(public.digest(pg_catalog.convert_to(p_token,'UTF8'),'sha256'),'hex'),
    v_now,p_actor_id,v_now+604800000,NULL,NULL,NULL
  ) RETURNING * INTO v_invite;
  SELECT u.id INTO v_recipient FROM public.users u
   WHERE pg_catalog.lower(u.email)=pg_catalog.lower(p_email);
  IF v_recipient IS NOT NULL THEN
    INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
    VALUES(
      'ntf_'||pg_catalog.encode(public.gen_random_bytes(16),'hex'),v_recipient,
      'Project invitation','You were invited to '||v_project.name||'. Joining is free.',
      false,v_now
    );
  END IF;
  out_id:=v_invite.id;out_project_id:=v_invite.project_id;out_email:=v_invite.email;
  out_role:=v_invite.role;out_token:=p_token;out_created_at:=v_invite.created_at;
  out_created_by_user_id:=v_invite.created_by_user_id;out_expires_at:=v_invite.expires_at;
  RETURN NEXT;
END
$$;

CREATE OR REPLACE FUNCTION public.lookup_invite_by_token(p_token text)
RETURNS SETOF public.invites
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT i.* FROM public.invites i JOIN public.projects p ON p.id=i.project_id
   WHERE i.token=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token,'UTF8'),'sha256'),'hex'
   )
     AND i.accepted_at IS NULL AND i.revoked_at IS NULL
     AND COALESCE(i.expires_at,i.created_at+604800000)>
       (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint
     AND p.archived_at IS NULL AND p.status<>'ARCHIVED'
$$;

CREATE OR REPLACE FUNCTION public.consume_project_invite(
  p_token text,p_user_id text,p_now bigint,p_member_created_at bigint
) RETURNS SETOF public.invites
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_invite public.invites%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_email text;
  v_now bigint;
  v_max numeric;
  v_used integer;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'invite user mismatch' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_invite FROM public.invites i
   WHERE i.token=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token,'UTF8'),'sha256'),'hex'
   ) FOR UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT u.email INTO v_email FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=v_invite.project_id FOR SHARE;
  IF NOT FOUND THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_invite.revoked_at IS NOT NULL OR v_invite.accepted_at IS NOT NULL
     OR v_invite.role='OWNER'
     OR COALESCE(v_invite.expires_at,v_invite.created_at+604800000)<=v_now
     OR pg_catalog.lower(v_email)<>pg_catalog.lower(v_invite.email)
     OR v_project.archived_at IS NOT NULL OR v_project.status='ARCHIVED'
     OR (v_project.visibility='PUBLIC' AND v_project.status='DRAFT') THEN RETURN;END IF;
  IF v_invite.role IN ('ADMIN','MAINTAINER','BUILDER','REVIEWER')
     AND v_project.owner_user_id<>p_user_id
     AND NOT EXISTS(
       SELECT 1 FROM public.project_members pm
        WHERE pm.project_id=v_invite.project_id AND pm.user_id=p_user_id
     ) THEN
    v_max:=COALESCE(public.user_numeric_entitlement(
      p_user_id,'max_external_active_builder',v_now
    ),3);
    v_used:=public.external_unsponsored_builder_count(p_user_id);
    IF v_used>=v_max THEN
      RAISE EXCEPTION 'unsponsored active builder quota exceeded'
        USING ERRCODE='P0001',DETAIL='used='||v_used||',max='||v_max;
    END IF;
  END IF;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(v_invite.project_id,p_user_id,v_invite.role,false,v_now)
  ON CONFLICT(project_id,user_id) DO NOTHING;
  UPDATE public.invites i SET accepted_at=v_now,accepted_by_user_id=p_user_id
   WHERE i.id=v_invite.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL
   RETURNING * INTO v_invite;
  IF FOUND THEN RETURN NEXT v_invite;END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.revoke_project_invite(
  p_id text,p_actor_id text,p_now bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_invite public.invites%ROWTYPE;
  v_now bigint;
BEGIN
  SELECT * INTO v_invite FROM public.invites i WHERE i.id=p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false;END IF;
  PERFORM 1 FROM public.projects p WHERE p.id=v_invite.project_id FOR SHARE;
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(v_invite.project_id,p_actor_id) THEN
    RETURN false;
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  UPDATE public.invites i SET revoked_at=v_now
   WHERE i.id=p_id AND i.revoked_at IS NULL AND i.accepted_at IS NULL;
  RETURN true;
END
$$;

REVOKE SELECT,INSERT,UPDATE,DELETE ON TABLE public.invites FROM app_user;
DROP POLICY IF EXISTS invites_select ON public.invites;
CREATE POLICY invites_select ON public.invites FOR SELECT USING(
  public.is_project_member(project_id)
  OR public.has_matching_project_invite(project_id,'MEMBER')
);
REVOKE ALL ON FUNCTION public.mint_project_invite(
  text,text,text,text,text,text,bigint,bigint
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mint_project_invite(
  text,text,text,text,text,text,bigint,bigint
) TO app_user;
REVOKE ALL ON FUNCTION public.lookup_invite_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_invite_by_token(text) TO app_user;

-- Join-link table reads expose only manager-visible metadata. Bearer use passes
-- the raw token to a DEFINER, which hashes it internally.
-- Keep the legacy p_token_hash input name: CREATE OR REPLACE requires existing
-- argument names even though callers pass the raw bearer, not its digest.
DROP FUNCTION IF EXISTS public.mint_project_join_link(text,text,text,bigint,bigint);
CREATE FUNCTION public.mint_project_join_link(
  p_id text,p_project_id text,p_actor_id text,p_created_at bigint,p_expires_at bigint
) RETURNS TABLE(out_token text,out_created_at bigint,out_expires_at bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects%ROWTYPE;
  v_token text;
  v_now bigint;
  v_duration bigint:=p_expires_at-p_created_at;
BEGIN
  SELECT * INTO v_project FROM public.projects p WHERE p.id=p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status<>'ACTIVE'
     OR v_project.visibility='PRIVATE'
     OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id,p_actor_id) THEN
    RAISE EXCEPTION 'join-link mint denied' USING ERRCODE='42501';
  END IF;
  IF v_duration<=0 OR v_duration>2592000000 THEN
    RAISE EXCEPTION 'join-link duration invalid' USING ERRCODE='22023';
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  v_token:='pjl_'||pg_catalog.encode(public.gen_random_bytes(32),'hex');
  INSERT INTO public.project_join_links(
    id,project_id,token_hash,created_by_user_id,created_at,expires_at,revoked_at
  ) VALUES(
    p_id,p_project_id,
    pg_catalog.encode(public.digest(pg_catalog.convert_to(v_token,'UTF8'),'sha256'),'hex'),
    p_actor_id,v_now,v_now+v_duration,NULL
  );
  out_token:=v_token;out_created_at:=v_now;out_expires_at:=v_now+v_duration;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION public.mint_project_join_link(text,text,text,bigint,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mint_project_join_link(text,text,text,bigint,bigint) TO app_user;

CREATE OR REPLACE FUNCTION public.lookup_project_by_join_link(p_token_hash text,p_now bigint)
RETURNS TABLE(
  link_id text,project_id text,created_by_user_id text,created_at bigint,
  expires_at bigint,revoked_at bigint,project_slug text,visibility text,
  status text,archived_at bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT l.id,l.project_id,l.created_by_user_id,l.created_at,l.expires_at,l.revoked_at,
         p.slug,p.visibility,p.status,p.archived_at
    FROM public.project_join_links l JOIN public.projects p ON p.id=l.project_id
   WHERE l.token_hash=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token_hash,'UTF8'),'sha256'),'hex'
   ) AND l.revoked_at IS NULL
     AND l.expires_at>(pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint
     AND p.archived_at IS NULL AND p.status='ACTIVE' AND p.visibility<>'PRIVATE'
$$;

CREATE OR REPLACE FUNCTION public.revoke_project_join_link(
  p_id text,p_project_id text,p_actor_id text,p_revoked_at bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint;
BEGIN
  PERFORM 1 FROM public.project_join_links l
   WHERE l.id=p_id AND l.project_id=p_project_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false;END IF;
  PERFORM 1 FROM public.projects p WHERE p.id=p_project_id FOR SHARE;
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id,p_actor_id) THEN RETURN false;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  UPDATE public.project_join_links l SET revoked_at=v_now
   WHERE l.id=p_id AND l.project_id=p_project_id AND l.revoked_at IS NULL;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION public.join_project_by_link(
  p_token_hash text,p_user_id text,p_now bigint,p_created_at bigint
) RETURNS TABLE(
  out_project_id text,out_project_slug text,out_user_id text,
  out_role text,out_sponsored boolean,out_created_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_member public.project_members%ROWTYPE;
  v_now bigint;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token_hash,'UTF8'),'sha256'),'hex'
   ) FOR UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=v_link.project_id FOR SHARE;
  IF NOT FOUND THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_link.revoked_at IS NOT NULL OR v_link.expires_at<=v_now
     OR v_project.archived_at IS NOT NULL OR v_project.status<>'ACTIVE'
     OR v_project.visibility='PRIVATE' THEN RETURN;END IF;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(v_project.id,p_user_id,'MEMBER',false,v_now)
  ON CONFLICT(project_id,user_id) DO NOTHING;
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id=v_project.id AND pm.user_id=p_user_id;
  out_project_id:=v_member.project_id;out_project_slug:=v_project.slug;
  out_user_id:=v_member.user_id;out_role:=v_member.role;
  out_sponsored:=v_member.sponsored;out_created_at:=v_member.created_at;
  RETURN NEXT;
END
$$;

CREATE OR REPLACE FUNCTION public.insert_join_request_guarded(
  p_id text,p_user_id text,p_project_id text,p_message text,p_token_hash text
) RETURNS TABLE(
  out_id text,out_project_id text,out_user_id text,out_message text,out_status text,
  out_created_at bigint,out_decided_at bigint,out_decided_by_user_id text,
  out_inserted boolean
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects%ROWTYPE;
  v_link public.project_join_links%ROWTYPE;
  v_now bigint;
  v_rows integer:=0;
  v_display text;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join request user mismatch' USING ERRCODE='42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_project_id||':'||p_user_id,0)
  );
  IF p_token_hash IS NOT NULL THEN
    SELECT * INTO v_link FROM public.project_join_links l
     WHERE l.token_hash=pg_catalog.encode(
       public.digest(pg_catalog.convert_to(p_token_hash,'UTF8'),'sha256'),'hex'
     ) FOR UPDATE;
    IF NOT FOUND OR v_link.project_id IS DISTINCT FROM p_project_id THEN RETURN;END IF;
  END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=p_project_id FOR SHARE;
  IF NOT FOUND THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_project.archived_at IS NOT NULL OR v_project.status<>'ACTIVE'
     OR v_project.visibility='PRIVATE'
     OR (p_token_hash IS NULL AND NOT public.can_view_project(p_project_id))
     OR (p_token_hash IS NOT NULL AND (v_link.revoked_at IS NOT NULL OR v_link.expires_at<=v_now))
     OR EXISTS(
       SELECT 1 FROM public.project_members pm
        WHERE pm.project_id=p_project_id AND pm.user_id=p_user_id
     )
     OR EXISTS(
       SELECT 1 FROM public.join_requests jr
        WHERE jr.project_id=p_project_id AND jr.user_id=p_user_id AND jr.status='APPROVED'
     ) THEN RETURN;END IF;
  INSERT INTO public.join_requests AS jr(
    id,project_id,user_id,message,status,created_at,decided_at,decided_by_user_id
  ) VALUES(p_id,p_project_id,p_user_id,COALESCE(p_message,''),'PENDING',v_now,NULL,NULL)
  ON CONFLICT(project_id,user_id) WHERE status='PENDING' DO NOTHING;
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  IF v_rows=1 THEN
    SELECT u.display_name INTO v_display FROM public.users u WHERE u.id=p_user_id;
    INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
    SELECT 'ntf_'||pg_catalog.encode(public.gen_random_bytes(16),'hex'),pm.user_id,
      'Project update',COALESCE(v_display,p_user_id)||' requested to join',false,v_now
      FROM public.project_members pm
     WHERE pm.project_id=p_project_id AND pm.role IN ('OWNER','ADMIN','MAINTAINER');
  END IF;
  RETURN QUERY SELECT jr.id,jr.project_id,jr.user_id,jr.message,jr.status,jr.created_at,
    jr.decided_at,jr.decided_by_user_id,v_rows=1
    FROM public.join_requests jr
   WHERE jr.project_id=p_project_id AND jr.user_id=p_user_id AND jr.status='PENDING';
END
$$;

CREATE OR REPLACE FUNCTION public.decide_join_request_guarded(
  p_request_id text,p_status text,p_actor_id text
) RETURNS SETOF public.join_requests
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_request public.join_requests%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_now bigint;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR p_status NOT IN ('APPROVED','DENIED') THEN RETURN;END IF;
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id=p_request_id;
  IF NOT FOUND THEN RETURN;END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_request.project_id||':'||v_request.user_id,0)
  );
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=v_request.project_id FOR SHARE;
  IF NOT FOUND OR NOT public.can_manage_project_members(v_request.project_id,p_actor_id) THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_request.status<>'PENDING' OR v_project.archived_at IS NOT NULL
     OR v_project.status<>'ACTIVE' THEN RETURN;END IF;
  UPDATE public.join_requests r SET status=p_status,decided_at=v_now,decided_by_user_id=p_actor_id
   WHERE r.id=p_request_id AND r.status='PENDING' RETURNING * INTO v_request;
  IF NOT FOUND THEN RETURN;END IF;
  IF p_status='APPROVED' THEN
    INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
    VALUES(v_request.project_id,v_request.user_id,'MEMBER',false,v_now)
    ON CONFLICT(project_id,user_id) DO NOTHING;
  END IF;
  RETURN NEXT v_request;
END
$$;

REVOKE SELECT ON TABLE public.project_join_links FROM app_user;
GRANT SELECT(id,project_id,created_by_user_id,created_at,expires_at,revoked_at)
  ON TABLE public.project_join_links TO app_user;
DROP POLICY IF EXISTS project_join_links_select ON public.project_join_links;
CREATE POLICY project_join_links_select ON public.project_join_links FOR SELECT USING(
  public.can_manage_project_invites(project_id,public.current_app_user())
);

-- Generic cross-user notification writes require manager authority over a
-- project containing the recipient. Time and read=false are always DB-derived.
CREATE OR REPLACE FUNCTION public.insert_user_notification(
  p_id text,p_user_id text,p_title text,p_body text,p_created_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint;
BEGIN
  IF session_user='app_service' OR p_user_id=public.current_app_user()
     OR public.is_platform_admin() THEN NULL;
  ELSIF public.current_app_user() IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.project_members recipient
     WHERE recipient.user_id=p_user_id
       AND public.can_manage_project_members(recipient.project_id,public.current_app_user())
  ) THEN NULL;
  ELSE RAISE EXCEPTION 'notification insert denied' USING ERRCODE='42501';END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
  VALUES(p_id,p_user_id,p_title,p_body,false,v_now);
END
$$;

CREATE OR REPLACE FUNCTION public.insert_project_maintainer_notification(
  p_project_id text,p_kind text
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text:=public.current_app_user();
  v_display text;
  v_body text;
  v_now bigint;
BEGIN
  IF v_actor IS NULL OR p_kind NOT IN ('builder_request','pledge_offer') THEN
    RAISE EXCEPTION 'notification insert denied' USING ERRCODE='42501';
  END IF;
  IF p_kind='builder_request' AND NOT EXISTS(
    SELECT 1 FROM public.project_members pm
     WHERE pm.project_id=p_project_id AND pm.user_id=v_actor
  ) THEN RAISE EXCEPTION 'notification insert denied' USING ERRCODE='42501';END IF;
  IF p_kind='pledge_offer' AND NOT EXISTS(
    SELECT 1 FROM public.pledges p
     WHERE p.project_id=p_project_id AND p.contributor_id=v_actor AND p.status='OFFERED'
  ) THEN RAISE EXCEPTION 'notification insert denied' USING ERRCODE='42501';END IF;
  SELECT u.display_name INTO v_display FROM public.users u WHERE u.id=v_actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'notification insert denied' USING ERRCODE='42501';END IF;
  v_body:=v_display||CASE p_kind WHEN 'builder_request' THEN ' requested Builder access'
                            ELSE ' offered a runner pledge' END;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
  SELECT 'ntf_'||pg_catalog.encode(public.gen_random_bytes(16),'hex'),pm.user_id,
    'Project update',v_body,false,v_now
    FROM public.project_members pm
   WHERE pm.project_id=p_project_id AND pm.role IN ('OWNER','ADMIN','MAINTAINER');
END
$$;
REVOKE ALL ON FUNCTION public.insert_project_maintainer_notification(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.insert_project_maintainer_notification(text,text) TO app_user;

DROP POLICY IF EXISTS organizations_select ON public.organizations;
CREATE POLICY organizations_select ON public.organizations FOR SELECT USING(
  public.is_org_member(id) OR public.is_platform_admin()
  OR EXISTS(
    SELECT 1 FROM public.projects p
     WHERE p.organization_id=organizations.id AND public.can_view_project(p.id)
  )
);
DROP POLICY IF EXISTS audit_log_select ON public.audit_log;
CREATE POLICY audit_log_select ON public.audit_log FOR SELECT USING(
  actor_user_id=public.current_app_user() OR public.is_platform_admin()
);

ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public
  REVOKE ALL ON TABLES FROM app_user,app_service;
ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC,app_user,app_service;
-- PostgreSQL's implicit PUBLIC EXECUTE default is owner-wide, so the matching
-- owner-wide revoke is required before any future routine is created.
ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC,app_user,app_service;

REVOKE CREATE ON SCHEMA public FROM PUBLIC,app_user,app_service;
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp',r.sig
    );
  END LOOP;
END
$$;

-- Identity linkage is part of the service completion transaction. Lock the
-- target account and consumed-state evidence before taking the authoritative
-- timestamp used by the fence and stored credential row.
CREATE OR REPLACE FUNCTION public.oauth_link_identity(
  p_user_id text, p_provider text, p_provider_user_id text, p_login text,
  p_id text, p_created_at bigint, p_state_hash text, p_now bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_state public.oauth_states%ROWTYPE;
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' OR p_provider <> 'github' THEN
    RAISE EXCEPTION 'oauth identity link requires app_service' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'oauth identity link user missing' USING ERRCODE='23503';
  END IF;
  SELECT * INTO v_state FROM public.oauth_states os
   WHERE os.state_hash=p_state_hash AND os.provider=p_provider FOR SHARE;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF NOT FOUND OR v_state.consumed_at IS NULL OR v_state.consumed_at<=v_now-60000 THEN
    RAISE EXCEPTION 'oauth identity link requires a recently consumed state'
      USING ERRCODE='42501';
  END IF;
  INSERT INTO public.oauth_identities(
    id,user_id,provider,provider_user_id,login,created_at
  ) VALUES(p_id,p_user_id,p_provider,p_provider_user_id,p_login,v_now);
END
$$;
REVOKE ALL ON FUNCTION public.oauth_link_identity(
  text,text,text,text,text,bigint,text,bigint
) FROM PUBLIC,app_user;
GRANT EXECUTE ON FUNCTION public.oauth_link_identity(
  text,text,text,text,text,bigint,text,bigint
) TO app_service;

-- Final pass-5 pin: the callable bearer is the raw token; only its digest is stored.
CREATE OR REPLACE FUNCTION public.join_project_by_link(
  p_token_hash text, p_user_id text, p_now bigint, p_created_at bigint
) RETURNS TABLE(
  out_project_id text, out_project_slug text, out_user_id text,
  out_role text, out_sponsored boolean, out_created_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint;
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_member public.project_members%ROWTYPE;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash = pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token_hash, 'UTF8'), 'sha256'), 'hex'
   ) FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id = v_link.project_id FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;
  v_now := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF v_link.revoked_at IS NOT NULL OR v_link.expires_at <= v_now
     OR v_project.archived_at IS NOT NULL OR v_project.status <> 'ACTIVE'
     OR v_project.visibility = 'PRIVATE' THEN RETURN; END IF;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(v_project.id,p_user_id,'MEMBER',false,v_now)
  ON CONFLICT(project_id,user_id) DO NOTHING;
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id=v_project.id AND pm.user_id=p_user_id;
  out_project_id:=v_member.project_id; out_project_slug:=v_project.slug;
  out_user_id:=v_member.user_id; out_role:=v_member.role;
  out_sponsored:=v_member.sponsored; out_created_at:=v_member.created_at;
  RETURN NEXT;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, app_user, app_service;
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND p.prosecdef
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp', r.sig
    );
  END LOOP;
END
$$;

-- Pass 6: canonical bearer, admission, and notification authority.

DROP FUNCTION IF EXISTS public.mint_project_invite(
  text,text,text,text,text,text,bigint,bigint
);
DROP FUNCTION IF EXISTS public.consume_project_invite(text,text,bigint,bigint);
DROP FUNCTION IF EXISTS public.lookup_invite_by_token(text);
DROP FUNCTION IF EXISTS public.insert_project_maintainer_notification(text,text);

CREATE FUNCTION public.mint_project_invite(
  p_id text,p_project_id text,p_email text,p_role text,p_actor_id text,
  p_created_at bigint,p_expires_at bigint
) RETURNS TABLE(
  out_id text,out_project_id text,out_email text,out_role text,out_token text,
  out_created_at bigint,out_created_by_user_id text,out_expires_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects%ROWTYPE;
  v_now bigint;
  v_duration bigint:=p_expires_at-p_created_at;
  v_token text;
  v_invite public.invites%ROWTYPE;
  v_recipient text;
BEGIN
  IF p_email IS NULL OR p_email !~ '@' OR pg_catalog.length(p_email)>320
     OR p_email ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid invite email' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status='ARCHIVED'
     OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR NOT public.can_manage_project_invites(p_project_id,p_actor_id)
     OR p_role NOT IN ('ADMIN','MAINTAINER','REVIEWER','BUILDER','MEMBER','OBSERVER','SPONSOR')
     OR (p_role IN ('ADMIN','MAINTAINER','REVIEWER','BUILDER')
         AND NOT public.can_manage_project_members(p_project_id,p_actor_id))
     OR (p_role='SPONSOR' AND NOT EXISTS(
       SELECT 1 FROM public.projects p WHERE p.id=p_project_id AND (
         p.owner_user_id=p_actor_id OR EXISTS(
           SELECT 1 FROM public.org_members om WHERE om.organization_id=p.organization_id
             AND om.user_id=p_actor_id AND om.role IN ('ORG_OWNER','ORG_BILLING_ADMIN')
         )
       )
     )) THEN
    RAISE EXCEPTION 'invite mint denied' USING ERRCODE='42501';
  END IF;
  IF v_duration<=0 OR v_duration>604800000 THEN
    RAISE EXCEPTION 'invite duration invalid' USING ERRCODE='22023';
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  v_token := 'invtok_'||pg_catalog.encode(public.gen_random_bytes(32),'hex');
  INSERT INTO public.invites(
    id,project_id,email,role,token,created_at,created_by_user_id,
    expires_at,accepted_at,accepted_by_user_id,revoked_at
  ) VALUES(
    p_id,p_project_id,pg_catalog.lower(pg_catalog.btrim(p_email)),p_role,
    pg_catalog.encode(public.digest(pg_catalog.convert_to(v_token,'UTF8'),'sha256'),'hex'),
    v_now,p_actor_id,v_now+v_duration,NULL,NULL,NULL
  ) RETURNING * INTO v_invite;
  SELECT u.id INTO v_recipient FROM public.users u
   WHERE pg_catalog.lower(u.email)=v_invite.email;
  IF v_recipient IS NOT NULL THEN
    INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
    VALUES(
      'ntf_invite:'||v_invite.id||':'||v_recipient,v_recipient,
      'Project invitation','You were invited to '||v_project.name||'. Joining is free.',
      false,v_now
    ) ON CONFLICT(id) DO NOTHING;
  END IF;
  out_id:=v_invite.id;out_project_id:=v_invite.project_id;out_email:=v_invite.email;
  out_role:=v_invite.role;out_token:=v_token;out_created_at:=v_invite.created_at;
  out_created_by_user_id:=v_invite.created_by_user_id;out_expires_at:=v_invite.expires_at;
  RETURN NEXT;
END
$$;

CREATE FUNCTION public.consume_project_invite(p_token text,p_user_id text)
RETURNS TABLE(
  id text,project_id text,email text,role text,created_at bigint,
  created_by_user_id text,expires_at bigint,accepted_at bigint,
  accepted_by_user_id text,revoked_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_invite public.invites%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_email text;
  v_now bigint;
  v_max numeric;
  v_used integer;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'invite user mismatch' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_invite FROM public.invites i
   WHERE i.token=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token,'UTF8'),'sha256'),'hex'
   );
  IF NOT FOUND THEN RETURN;END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_invite.project_id||':'||p_user_id,0)
  );
  SELECT * INTO v_invite FROM public.invites i
   WHERE i.token=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token,'UTF8'),'sha256'),'hex'
   ) FOR UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT u.email INTO v_email FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=v_invite.project_id FOR SHARE;
  IF NOT FOUND THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_invite.revoked_at IS NOT NULL OR v_invite.accepted_at IS NOT NULL
     OR v_invite.role='OWNER'
     OR COALESCE(v_invite.expires_at,v_invite.created_at+604800000)<=v_now
     OR pg_catalog.lower(v_email)<>pg_catalog.lower(v_invite.email)
     OR v_project.archived_at IS NOT NULL OR v_project.status<>'ACTIVE' THEN RETURN;END IF;
  IF v_invite.role IN ('ADMIN','MAINTAINER','BUILDER','REVIEWER')
     AND v_project.owner_user_id<>p_user_id
     AND NOT EXISTS(
       SELECT 1 FROM public.project_members pm
        WHERE pm.project_id=v_invite.project_id AND pm.user_id=p_user_id
     ) THEN
    v_max:=COALESCE(public.user_numeric_entitlement(
      p_user_id,'max_external_active_builder',v_now
    ),3);
    v_used:=public.external_unsponsored_builder_count(p_user_id);
    IF v_used>=v_max THEN
      RAISE EXCEPTION 'unsponsored active builder quota exceeded'
        USING ERRCODE='P0001',DETAIL='used='||v_used||',max='||v_max;
    END IF;
  END IF;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(v_invite.project_id,p_user_id,v_invite.role,false,v_now)
  ON CONFLICT ON CONSTRAINT project_members_pkey DO NOTHING;
  UPDATE public.invites i SET accepted_at=v_now,accepted_by_user_id=p_user_id
   WHERE i.id=v_invite.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL
   RETURNING * INTO v_invite;
  IF NOT FOUND THEN RETURN;END IF;
  UPDATE public.join_requests r
     SET status='APPROVED',decided_at=v_now,decided_by_user_id=p_user_id
   WHERE r.project_id=v_invite.project_id AND r.user_id=p_user_id AND r.status='PENDING';
  RETURN QUERY SELECT
    v_invite.id,v_invite.project_id,v_invite.email,v_invite.role,v_invite.created_at,
    v_invite.created_by_user_id,v_invite.expires_at,v_invite.accepted_at,
    v_invite.accepted_by_user_id,v_invite.revoked_at;
END
$$;

CREATE OR REPLACE FUNCTION public.join_project_community(
  p_project_id text,p_user_id text,p_created_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project public.projects%ROWTYPE;
  v_now bigint;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'membership user mismatch' USING ERRCODE='42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_project_id||':'||p_user_id,0)
  );
  SELECT * INTO v_project FROM public.projects p WHERE p.id=p_project_id FOR SHARE;
  IF NOT FOUND OR v_project.archived_at IS NOT NULL OR v_project.status<>'ACTIVE' THEN
    RAISE EXCEPTION 'membership join denied' USING ERRCODE='42501';
  END IF;
  IF v_project.visibility='PRIVATE' AND v_project.owner_user_id<>p_user_id
     AND NOT public.has_matching_project_invite(p_project_id,'MEMBER') THEN
    RAISE EXCEPTION 'membership join denied' USING ERRCODE='42501';
  END IF;
  IF v_project.visibility='UNLISTED' AND NOT public.can_view_project(p_project_id) THEN
    RAISE EXCEPTION 'membership join denied' USING ERRCODE='42501';
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(p_project_id,p_user_id,'MEMBER',false,v_now)
  ON CONFLICT(project_id,user_id) DO NOTHING;
  UPDATE public.join_requests r
     SET status='APPROVED',decided_at=v_now,decided_by_user_id=p_user_id
   WHERE r.project_id=p_project_id AND r.user_id=p_user_id AND r.status='PENDING';
END
$$;

CREATE OR REPLACE FUNCTION public.join_project_by_link(
  p_token_hash text,p_user_id text,p_now bigint,p_created_at bigint
) RETURNS TABLE(
  out_project_id text,out_project_slug text,out_user_id text,
  out_role text,out_sponsored boolean,out_created_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_link public.project_join_links%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_member public.project_members%ROWTYPE;
  v_now bigint;
BEGIN
  IF p_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'join user mismatch' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token_hash,'UTF8'),'sha256'),'hex'
   );
  IF NOT FOUND THEN RETURN;END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_link.project_id||':'||p_user_id,0)
  );
  SELECT * INTO v_link FROM public.project_join_links l
   WHERE l.token_hash=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_token_hash,'UTF8'),'sha256'),'hex'
   ) FOR UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=v_link.project_id FOR SHARE;
  IF NOT FOUND THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_link.revoked_at IS NOT NULL OR v_link.expires_at<=v_now
     OR v_project.archived_at IS NOT NULL OR v_project.status<>'ACTIVE'
     OR v_project.visibility='PRIVATE' THEN RETURN;END IF;
  INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
  VALUES(v_project.id,p_user_id,'MEMBER',false,v_now)
  ON CONFLICT(project_id,user_id) DO NOTHING;
  UPDATE public.join_requests r
     SET status='APPROVED',decided_at=v_now,decided_by_user_id=p_user_id
   WHERE r.project_id=v_project.id AND r.user_id=p_user_id AND r.status='PENDING';
  SELECT * INTO v_member FROM public.project_members pm
   WHERE pm.project_id=v_project.id AND pm.user_id=p_user_id;
  out_project_id:=v_member.project_id;out_project_slug:=v_project.slug;
  out_user_id:=v_member.user_id;out_role:=v_member.role;
  out_sponsored:=v_member.sponsored;out_created_at:=v_member.created_at;
  RETURN NEXT;
END
$$;

CREATE OR REPLACE FUNCTION public.decide_join_request_guarded(
  p_request_id text,p_status text,p_actor_id text
) RETURNS SETOF public.join_requests
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_request public.join_requests%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_now bigint;
BEGIN
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR p_status NOT IN ('APPROVED','DENIED') THEN RETURN;END IF;
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id=p_request_id;
  IF NOT FOUND THEN RETURN;END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_request.project_id||':'||v_request.user_id,0)
  );
  SELECT * INTO v_request FROM public.join_requests r WHERE r.id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN;END IF;
  SELECT * INTO v_project FROM public.projects p WHERE p.id=v_request.project_id FOR SHARE;
  IF NOT FOUND OR NOT public.can_manage_project_members(v_request.project_id,p_actor_id) THEN RETURN;END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_request.status<>'PENDING' OR v_project.archived_at IS NOT NULL
     OR v_project.status<>'ACTIVE' THEN RETURN;END IF;
  UPDATE public.join_requests r SET status=p_status,decided_at=v_now,decided_by_user_id=p_actor_id
   WHERE r.id=p_request_id AND r.status='PENDING' RETURNING * INTO v_request;
  IF NOT FOUND THEN RETURN;END IF;
  IF p_status='APPROVED' THEN
    INSERT INTO public.project_members(project_id,user_id,role,sponsored,created_at)
    VALUES(v_request.project_id,v_request.user_id,'MEMBER',false,v_now)
    ON CONFLICT(project_id,user_id) DO NOTHING;
    INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
    VALUES(
      'ntf_join_approved:'||v_request.id,v_request.user_id,
      'Join request approved','You can now access '||v_project.name||'.',false,v_now
    ) ON CONFLICT(id) DO NOTHING;
  END IF;
  RETURN NEXT v_request;
END
$$;

CREATE OR REPLACE FUNCTION public.insert_user_notification(
  p_id text,p_user_id text,p_title text,p_body text,p_created_at bigint
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_now bigint;
BEGIN
  IF session_user<>'app_service' THEN
    RAISE EXCEPTION 'notification insert denied' USING ERRCODE='42501';
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
  VALUES(p_id,p_user_id,p_title,p_body,false,v_now);
END
$$;

CREATE FUNCTION public.notify_builder_request(p_project_id text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text:=public.current_app_user();
  v_display text;
  v_now bigint;
BEGIN
  SELECT u.display_name INTO v_display
    FROM public.users u JOIN public.project_members pm ON pm.user_id=u.id
   WHERE pm.project_id=p_project_id AND pm.user_id=v_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'builder request notification denied' USING ERRCODE='42501';
  END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
  SELECT 'ntf_builder_request:'||p_project_id||':'||v_actor||':'||pm.user_id,
    pm.user_id,'Project update',v_display||' requested Builder access',false,v_now
    FROM public.project_members pm
   WHERE pm.project_id=p_project_id AND pm.role IN ('OWNER','ADMIN','MAINTAINER')
  ON CONFLICT(id) DO NOTHING;
END
$$;

CREATE FUNCTION public.notify_pledge_offer(p_pledge_id text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_pledge public.pledges%ROWTYPE;
  v_display text;
  v_now bigint;
BEGIN
  SELECT * INTO v_pledge FROM public.pledges p WHERE p.id=p_pledge_id FOR SHARE;
  IF NOT FOUND OR v_pledge.contributor_id IS DISTINCT FROM public.current_app_user()
     OR v_pledge.status<>'OFFERED' THEN
    RAISE EXCEPTION 'pledge notification denied' USING ERRCODE='42501';
  END IF;
  SELECT u.display_name INTO v_display FROM public.users u WHERE u.id=v_pledge.contributor_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'pledge notification denied' USING ERRCODE='42501';END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
  SELECT 'ntf_pledge_offer:'||v_pledge.id||':'||pm.user_id,
    pm.user_id,'Project update',v_display||' offered a runner pledge',false,v_now
    FROM public.project_members pm
   WHERE pm.project_id=v_pledge.project_id AND pm.role IN ('OWNER','ADMIN','MAINTAINER')
  ON CONFLICT(id) DO NOTHING;
END
$$;

CREATE FUNCTION public.notify_project_builder_grant(p_project_id text,p_user_id text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_project_name text;
  v_now bigint;
BEGIN
  IF public.current_app_user() IS NULL
     OR NOT public.can_manage_project_members(p_project_id,public.current_app_user())
     OR NOT EXISTS(
       SELECT 1 FROM public.project_members pm
        WHERE pm.project_id=p_project_id AND pm.user_id=p_user_id
          AND pm.role IN ('ADMIN','MAINTAINER','REVIEWER','BUILDER')
     ) THEN
    RAISE EXCEPTION 'builder grant notification denied' USING ERRCODE='42501';
  END IF;
  SELECT p.name INTO v_project_name FROM public.projects p WHERE p.id=p_project_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'builder grant notification denied' USING ERRCODE='42501';END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  INSERT INTO public.notifications(id,user_id,title,body,read,created_at)
  VALUES(
    'ntf_builder_grant:'||p_project_id||':'||p_user_id,p_user_id,
    'Builder access granted','You can now pledge work on '||v_project_name||'.',false,v_now
  ) ON CONFLICT(id) DO NOTHING;
END
$$;

REVOKE ALL ON FUNCTION public.mint_project_invite(
  text,text,text,text,text,bigint,bigint
) FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.mint_project_invite(
  text,text,text,text,text,bigint,bigint
) TO app_user;
REVOKE ALL ON FUNCTION public.consume_project_invite(text,text) FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.consume_project_invite(text,text) TO app_user;
REVOKE SELECT,INSERT,UPDATE,DELETE ON TABLE public.invites FROM app_user;

REVOKE ALL ON FUNCTION public.join_project_community(text,text,bigint)
  FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.join_project_community(text,text,bigint) TO app_user;
REVOKE ALL ON FUNCTION public.join_project_by_link(text,text,bigint,bigint)
  FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.join_project_by_link(text,text,bigint,bigint) TO app_user;
REVOKE ALL ON FUNCTION public.decide_join_request_guarded(text,text,text)
  FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.decide_join_request_guarded(text,text,text) TO app_user;

REVOKE ALL ON FUNCTION public.insert_user_notification(text,text,text,text,bigint)
  FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.insert_user_notification(text,text,text,text,bigint)
  TO app_service;
REVOKE ALL ON FUNCTION public.notify_builder_request(text) FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.notify_builder_request(text) TO app_user;
REVOKE ALL ON FUNCTION public.notify_pledge_offer(text) FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.notify_pledge_offer(text) TO app_user;
REVOKE ALL ON FUNCTION public.notify_project_builder_grant(text,text) FROM PUBLIC,app_user,app_service;
GRANT EXECUTE ON FUNCTION public.notify_project_builder_grant(text,text) TO app_user;

REVOKE CREATE ON SCHEMA public FROM PUBLIC,app_user,app_service;
