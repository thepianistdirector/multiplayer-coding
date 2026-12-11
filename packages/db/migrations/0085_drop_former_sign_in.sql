-- Drops the tables of the sign-in the app had before Clerk (#203): GitHub OAuth states and identities,
-- emailed sign-in links, and the stored copies of the mail it sent. The code that used them is gone.

-- Account transfer is the one function that stays and touched them: it no longer has an identity to delete.
CREATE OR REPLACE FUNCTION public.claim_unverified_account(p_user_id text, p_at bigint, p_dead_password_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
  RETURN true;
END
$function$;

DROP FUNCTION public.insert_oauth_state(text, text, text, text, text, text, text, bigint, bigint);
DROP FUNCTION public.claim_oauth_state(text, text);
DROP FUNCTION public.release_oauth_state_claim(text, text);
DROP FUNCTION public.stage_oauth_identity(text, text, text, text, text, text);
DROP FUNCTION public.consume_staged_oauth_state(text);
DROP FUNCTION public.oauth_link_identity(text, text, text, text, text, bigint, text, bigint);
DROP FUNCTION public.lookup_oauth_identity(text, text);
DROP FUNCTION public.lookup_oauth_identity_service(text, text);
DROP FUNCTION public.insert_magic_link_token(text, text, text, text, text, text, text, bigint, bigint);
DROP FUNCTION public.consume_magic_link_token(text, bigint);
DROP FUNCTION public.mark_email_sent(text);

-- No CASCADE: anything else that depended on one of these would stop the migration.
DROP TABLE public.oauth_states;
DROP TABLE public.magic_link_tokens;
DROP TABLE public.oauth_identities;
DROP TABLE public.emails;
