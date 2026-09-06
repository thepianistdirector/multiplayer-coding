-- Public author-supplied metadata, separate from identity/credential columns.
-- Existing users and public identity lookup functions remain unchanged.
CREATE TABLE profile_details (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  links jsonb NOT NULL DEFAULT '[]'::jsonb,
  CONSTRAINT profile_skills_array CHECK (
    CASE WHEN jsonb_typeof(skills) = 'array' THEN jsonb_array_length(skills) <= 30 ELSE false END
  ),
  CONSTRAINT profile_links_array CHECK (
    CASE WHEN jsonb_typeof(links) = 'array' THEN jsonb_array_length(links) <= 20 ELSE false END
  )
);
ALTER TABLE profile_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_details FORCE ROW LEVEL SECURITY;
CREATE POLICY profile_details_read ON profile_details FOR SELECT TO app_user USING (true);
CREATE POLICY profile_details_insert ON profile_details FOR INSERT TO app_user
  WITH CHECK (user_id = current_app_user());
CREATE POLICY profile_details_update ON profile_details FOR UPDATE TO app_user
  USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user());
REVOKE ALL ON profile_details FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON profile_details TO app_user;
