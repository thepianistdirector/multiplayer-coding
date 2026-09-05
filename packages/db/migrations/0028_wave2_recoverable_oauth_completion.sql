-- Recoverable OAuth completion: lease provider exchange, stage safe identity,
-- then consume state in the same transaction as local account completion.

ALTER TABLE public.oauth_states
  ALTER COLUMN code_verifier DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS claim_hash text,
  ADD COLUMN IF NOT EXISTS claim_expires_at bigint,
  ADD COLUMN IF NOT EXISTS staged_provider_user_id text,
  ADD COLUMN IF NOT EXISTS staged_login text,
  ADD COLUMN IF NOT EXISTS staged_email text,
  ADD COLUMN IF NOT EXISTS staged_display_name text,
  ADD COLUMN IF NOT EXISTS staged_at bigint,
  ADD COLUMN IF NOT EXISTS completion_expires_at bigint;

DROP FUNCTION IF EXISTS public.consume_oauth_state(text,bigint);

CREATE OR REPLACE FUNCTION public.claim_oauth_state(
  p_state_hash text, p_claim text
) RETURNS TABLE(
  id text, state_hash text, provider text, purpose text, session_id text,
  redirect_to text, code_verifier text, phase text,
  staged_provider_user_id text, staged_login text, staged_email text,
  staged_display_name text, staged_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_state public.oauth_states%ROWTYPE;
  v_now bigint;
  v_claim_hash text;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth state claim requires app_service' USING ERRCODE='42501';
  END IF;
  IF p_claim IS NULL OR p_claim='' OR pg_catalog.length(p_claim)>512 THEN
    RAISE EXCEPTION 'invalid oauth claim' USING ERRCODE='22023';
  END IF;
  v_claim_hash := pg_catalog.encode(
    public.digest(pg_catalog.convert_to(p_claim,'UTF8'),'sha256'),'hex'
  );
  SELECT * INTO v_state FROM public.oauth_states os
   WHERE os.state_hash=p_state_hash FOR UPDATE;
  IF NOT FOUND OR v_state.consumed_at IS NOT NULL THEN RETURN; END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;

  IF v_state.staged_at IS NOT NULL THEN
    IF v_state.completion_expires_at IS NULL OR v_state.completion_expires_at<=v_now THEN
      RETURN;
    END IF;
    RETURN QUERY SELECT
      v_state.id,v_state.state_hash,v_state.provider,v_state.purpose,v_state.session_id,
      v_state.redirect_to,NULL::text,'staged'::text,
      v_state.staged_provider_user_id,v_state.staged_login,v_state.staged_email,
      v_state.staged_display_name,v_state.staged_at;
    RETURN;
  END IF;

  IF v_state.expires_at<=v_now OR (
    v_state.claim_hash IS NOT NULL AND v_state.claim_expires_at IS NOT NULL
    AND v_state.claim_expires_at>v_now
  ) THEN RETURN; END IF;

  UPDATE public.oauth_states os
     SET claim_hash=v_claim_hash, claim_expires_at=v_now+30000
   WHERE os.id=v_state.id;
  RETURN QUERY SELECT
    v_state.id,v_state.state_hash,v_state.provider,v_state.purpose,v_state.session_id,
    v_state.redirect_to,v_state.code_verifier,'pending'::text,
    NULL::text,NULL::text,NULL::text,NULL::text,NULL::bigint;
END
$$;

CREATE OR REPLACE FUNCTION public.release_oauth_state_claim(
  p_state_hash text, p_claim text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth state release requires app_service' USING ERRCODE='42501';
  END IF;
  UPDATE public.oauth_states os
     SET claim_hash=NULL, claim_expires_at=NULL
   WHERE os.state_hash=p_state_hash AND os.claim_hash=pg_catalog.encode(
     public.digest(pg_catalog.convert_to(p_claim,'UTF8'),'sha256'),'hex'
   )
     AND os.consumed_at IS NULL AND os.staged_at IS NULL;
  RETURN FOUND;
END
$$;

CREATE OR REPLACE FUNCTION public.stage_oauth_identity(
  p_state_hash text, p_claim text, p_provider_user_id text,
  p_login text, p_email text, p_display_name text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_state public.oauth_states%ROWTYPE;
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth identity staging requires app_service' USING ERRCODE='42501';
  END IF;
  IF p_provider_user_id IS NULL OR p_provider_user_id='' OR pg_catalog.length(p_provider_user_id)>255
     OR p_provider_user_id ~ '[[:cntrl:]]'
     OR p_login IS NULL OR p_login='' OR pg_catalog.length(p_login)>255
     OR p_login ~ '[[:cntrl:]]'
     OR p_display_name IS NULL OR p_display_name='' OR pg_catalog.length(p_display_name)>255
     OR p_display_name ~ '[[:cntrl:]]'
     OR (p_email IS NOT NULL AND (pg_catalog.length(p_email)>320 OR p_email ~ '[[:cntrl:]]'))
  THEN
    RAISE EXCEPTION 'invalid staged oauth identity' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_state FROM public.oauth_states os
   WHERE os.state_hash=p_state_hash FOR UPDATE;
  IF NOT FOUND OR v_state.consumed_at IS NOT NULL OR v_state.staged_at IS NOT NULL
     OR v_state.claim_hash IS DISTINCT FROM pg_catalog.encode(
       public.digest(pg_catalog.convert_to(p_claim,'UTF8'),'sha256'),'hex'
     ) THEN RETURN false; END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_state.expires_at<=v_now THEN RETURN false; END IF;
  UPDATE public.oauth_states os SET
    code_verifier=NULL,
    claim_hash=NULL,
    claim_expires_at=NULL,
    staged_provider_user_id=p_provider_user_id,
    staged_login=p_login,
    staged_email=p_email,
    staged_display_name=p_display_name,
    staged_at=v_now,
    completion_expires_at=v_now+300000
   WHERE os.id=v_state.id;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION public.consume_staged_oauth_state(p_state_hash text)
RETURNS TABLE(
  id text, state_hash text, provider text, purpose text, session_id text,
  redirect_to text, provider_user_id text, login text, email text,
  display_name text, staged_at bigint, consumed_at bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_state public.oauth_states%ROWTYPE;
  v_now bigint;
BEGIN
  IF session_user <> 'app_service' THEN
    RAISE EXCEPTION 'oauth completion requires app_service' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_state FROM public.oauth_states os
   WHERE os.state_hash=p_state_hash FOR UPDATE;
  IF NOT FOUND OR v_state.consumed_at IS NOT NULL OR v_state.staged_at IS NULL THEN RETURN; END IF;
  v_now := (pg_catalog.date_part('epoch',pg_catalog.clock_timestamp())*1000)::bigint;
  IF v_state.completion_expires_at IS NULL OR v_state.completion_expires_at<=v_now THEN RETURN; END IF;
  UPDATE public.oauth_states os SET
    consumed_at=v_now,
    code_verifier=NULL,
    claim_hash=NULL,
    claim_expires_at=NULL,
    staged_provider_user_id=NULL,
    staged_login=NULL,
    staged_email=NULL,
    staged_display_name=NULL,
    staged_at=NULL,
    completion_expires_at=NULL
   WHERE os.id=v_state.id;
  RETURN QUERY SELECT
    v_state.id,v_state.state_hash,v_state.provider,v_state.purpose,v_state.session_id,
    v_state.redirect_to,v_state.staged_provider_user_id,v_state.staged_login,
    v_state.staged_email,v_state.staged_display_name,v_state.staged_at,v_now;
END
$$;

REVOKE SELECT,INSERT,UPDATE,DELETE ON TABLE public.oauth_states FROM PUBLIC,app_user,app_service;
REVOKE ALL ON FUNCTION public.claim_oauth_state(text,text) FROM PUBLIC,app_user;
REVOKE ALL ON FUNCTION public.release_oauth_state_claim(text,text) FROM PUBLIC,app_user;
REVOKE ALL ON FUNCTION public.stage_oauth_identity(text,text,text,text,text,text) FROM PUBLIC,app_user;
REVOKE ALL ON FUNCTION public.consume_staged_oauth_state(text) FROM PUBLIC,app_user;
GRANT EXECUTE ON FUNCTION public.claim_oauth_state(text,text) TO app_service;
GRANT EXECUTE ON FUNCTION public.release_oauth_state_claim(text,text) TO app_service;
GRANT EXECUTE ON FUNCTION public.stage_oauth_identity(text,text,text,text,text,text) TO app_service;
GRANT EXECUTE ON FUNCTION public.consume_staged_oauth_state(text) TO app_service;

REVOKE CREATE ON SCHEMA public FROM PUBLIC,app_user,app_service;
