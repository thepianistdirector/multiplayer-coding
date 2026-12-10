-- A project owner adds or removes a co-maintainer by username (#203 B2). The older role functions require a
-- password to be entered again, which an account signed in through Clerk does not have, so no one using the
-- web could change a role.
--
-- Adding gives the maintainer role (an admin stays an admin). Removing takes only the maintainer role and
-- leaves a member. The owner's row is never touched.
CREATE FUNCTION public.set_project_co_maintainer(
  p_project_id text, p_user_id text, p_actor_id text, p_maintainer boolean, p_now bigint
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_owner text;
BEGIN
  SELECT p.owner_user_id INTO v_owner FROM public.projects p
   WHERE p.id = p_project_id AND p.archived_at IS NULL AND p.status <> 'ARCHIVED'
   FOR UPDATE;
  -- An archived or missing project leaves v_owner NULL, which a NULL actor would otherwise match.
  IF NOT FOUND
     OR p_actor_id IS NULL
     OR p_actor_id IS DISTINCT FROM public.current_app_user()
     OR v_owner IS DISTINCT FROM p_actor_id
     OR p_user_id IS NOT DISTINCT FROM v_owner THEN
    RAISE EXCEPTION 'co-maintainer change denied' USING ERRCODE = '42501';
  END IF;
  IF p_maintainer THEN
    INSERT INTO public.project_members AS pm (project_id, user_id, role, sponsored, created_at)
    VALUES (p_project_id, p_user_id, 'MAINTAINER', false, p_now)
    ON CONFLICT (project_id, user_id) DO UPDATE SET role = 'MAINTAINER'
     WHERE pm.role NOT IN ('OWNER', 'ADMIN');
  ELSE
    UPDATE public.project_members pm SET role = 'MEMBER'
     WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id AND pm.role = 'MAINTAINER';
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.set_project_co_maintainer(text, text, text, boolean, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_project_co_maintainer(text, text, text, boolean, bigint) TO app_user;

-- The old builder bookkeeping (0027) runs on any role update: it refuses one while the project is paused
-- or a draft, and tells the person they can "pledge work". Neither belongs to naming a maintainer.
DROP TRIGGER project_members_builder_access_grant ON public.project_members;
CREATE TRIGGER project_members_builder_access_grant
AFTER UPDATE OF role, sponsored ON public.project_members
FOR EACH ROW WHEN (NEW.role IS DISTINCT FROM 'MAINTAINER')
EXECUTE FUNCTION public.record_builder_access_grant();
