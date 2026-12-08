-- Sessions minted from an external identity provider's session (Clerk) end with that session.
-- The app keeps its own session (mp_session) for every request and row-level security; this table
-- records which provider session it came from, so a provider webhook (sign-out elsewhere, revocation,
-- password change, account deletion) revokes exactly the app sessions it backed.

CREATE TABLE public.external_session_links (
  session_id text PRIMARY KEY REFERENCES public.sessions (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('clerk')),
  external_session_id text NOT NULL CHECK (length(external_session_id) BETWEEN 1 AND 200),
  created_at bigint NOT NULL
);
CREATE INDEX external_session_links_external_idx ON public.external_session_links (provider, external_session_id);
CREATE INDEX external_session_links_user_idx ON public.external_session_links (user_id);

-- Only the definers below touch it.
ALTER TABLE public.external_session_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_session_links FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.external_session_links FROM PUBLIC, app_user, app_service;

-- Called in the transaction that issued the session, with the actor set to its user.
CREATE FUNCTION public.link_external_session(p_session_id text, p_provider text, p_external_session_id text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id text;
BEGIN
  IF session_user <> 'app_service' OR p_provider IS DISTINCT FROM 'clerk'
     OR p_external_session_id IS NULL OR length(p_external_session_id) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'external session link denied' USING ERRCODE = '42501';
  END IF;
  SELECT s.user_id INTO v_user_id FROM public.sessions s
    WHERE s.id = p_session_id AND s.revoked_at IS NULL FOR UPDATE;
  IF v_user_id IS NULL OR v_user_id IS DISTINCT FROM public.current_app_user() THEN
    RAISE EXCEPTION 'external session link denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.external_session_links(session_id, user_id, provider, external_session_id, created_at)
    VALUES (p_session_id, v_user_id, p_provider, p_external_session_id,
            floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint);
END
$$;
REVOKE ALL ON FUNCTION public.link_external_session(text, text, text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.link_external_session(text, text, text) TO app_service;

-- Ends the app sessions backed by one provider session, or (p_external_session_id NULL) every app
-- session of one user. Same lock order as issuance and recovery: users, sessions, refresh tokens.
CREATE FUNCTION public.revoke_external_sessions(p_provider text, p_external_session_id text, p_user_id text)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_sessions text[];
  v_count integer;
BEGIN
  IF session_user <> 'app_service' OR p_provider IS DISTINCT FROM 'clerk'
     OR (p_external_session_id IS NULL) = (p_user_id IS NULL) THEN
    RAISE EXCEPTION 'external session revocation denied' USING ERRCODE = '42501';
  END IF;
  IF p_external_session_id IS NOT NULL THEN
    SELECT array_agg(l.session_id ORDER BY l.session_id) INTO v_sessions FROM public.external_session_links l
      WHERE l.provider = p_provider AND l.external_session_id = p_external_session_id;
  ELSE
    SELECT array_agg(s.id ORDER BY s.id) INTO v_sessions FROM public.sessions s WHERE s.user_id = p_user_id;
  END IF;
  IF v_sessions IS NULL THEN
    RETURN 0;
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id IN (SELECT s.user_id FROM public.sessions s WHERE s.id = ANY (v_sessions))
    ORDER BY u.id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.sessions s WHERE s.id = ANY (v_sessions) ORDER BY s.id FOR UPDATE;
  PERFORM 1 FROM public.refresh_tokens r WHERE r.session_id = ANY (v_sessions) ORDER BY r.id FOR UPDATE;
  UPDATE public.sessions SET revoked_at = COALESCE(revoked_at, v_now) WHERE id = ANY (v_sessions) AND revoked_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  UPDATE public.refresh_tokens SET consumed_at = COALESCE(consumed_at, v_now) WHERE session_id = ANY (v_sessions);
  RETURN v_count;
END
$$;
REVOKE ALL ON FUNCTION public.revoke_external_sessions(text, text, text) FROM PUBLIC, app_user;
GRANT EXECUTE ON FUNCTION public.revoke_external_sessions(text, text, text) TO app_service;
