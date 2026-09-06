-- Match the tenant-table RLS contract for existing publication records.
-- Policies, grants and application roles remain unchanged.
ALTER TABLE public.task_publications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.task_publication_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.task_publication_drafts FORCE ROW LEVEL SECURITY;
