ALTER TABLE projects
  ADD COLUMN cover_alt_text text,
  ADD COLUMN campaign_links jsonb,
  ADD COLUMN campaign_story_sections jsonb;

ALTER TABLE projects
  ADD CONSTRAINT projects_campaign_links_array
    CHECK (campaign_links IS NULL OR jsonb_typeof(campaign_links) = 'array'),
  ADD CONSTRAINT projects_campaign_story_sections_array
    CHECK (campaign_story_sections IS NULL OR jsonb_typeof(campaign_story_sections) = 'array');
