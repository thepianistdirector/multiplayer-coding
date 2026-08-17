-- Public profile lookups for anonymous viewers. users RLS hides password_hash
-- from SELECT *; these helpers return only public columns.
CREATE OR REPLACE FUNCTION lookup_public_profile(p_username text)
RETURNS TABLE (
  id text,
  username text,
  display_name text,
  bio text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.username, u.display_name, u.bio
  FROM users u
  WHERE u.username = p_username
$$;

CREATE OR REPLACE FUNCTION lookup_public_profiles(p_ids text[])
RETURNS TABLE (
  id text,
  username text,
  display_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.username, u.display_name
  FROM users u
  WHERE u.id = ANY(p_ids)
$$;

REVOKE ALL ON FUNCTION lookup_public_profile(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_public_profiles(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_public_profile(text) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_public_profiles(text[]) TO app_user;
