-- Wave 2, fix round 6: drop two table grants that do nothing today.
--
-- 0011 granted app_user SELECT on oauth_states and magic_link_tokens. Both tables
-- carry FORCE ROW LEVEL SECURITY with no SELECT policy for app_user, so the grant
-- is inert: every read is denied by RLS regardless. Reads that are supposed to
-- work go through the SECURITY DEFINER consume functions.
--
-- Inert is not the same as harmless. A privilege that is only neutralised by the
-- absence of a policy becomes a raw-token read the day somebody adds one for an
-- unrelated reason, and these two tables hold the OAuth state secrets and the
-- magic-link token hashes. Removing the grant means a future policy has to grant
-- the privilege deliberately.
REVOKE SELECT ON oauth_states FROM app_user;
REVOKE SELECT ON magic_link_tokens FROM app_user;
