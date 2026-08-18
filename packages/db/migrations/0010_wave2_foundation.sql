-- Wave 2 foundation (WP2-F): username claim timestamp + case-insensitive uniqueness.
-- Other Wave 2 tables are declared in Drizzle / TENANT_TABLES but created by
-- 0011–0013 (WP2-A/B/C).

ALTER TABLE users ADD COLUMN username_claimed_at bigint;
UPDATE users SET username_claimed_at = created_at WHERE username_claimed_at IS NULL;
CREATE UNIQUE INDEX users_username_lower_idx ON users (lower(username));

-- 0008 uses column-level grants on users; extend them so app_user can read the
-- claim timestamp and claimUsername (WP2-A) can update it on the own row.
GRANT SELECT (username_claimed_at) ON users TO app_user;
GRANT UPDATE (username_claimed_at) ON users TO app_user;
