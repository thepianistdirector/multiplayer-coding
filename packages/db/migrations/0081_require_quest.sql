-- A project can require every outside pull request to name a quest. Off until a maintainer turns it on.
CREATE TABLE public.gauntlet_project_rules (
  project_id text PRIMARY KEY REFERENCES public.projects (id) ON DELETE CASCADE,
  require_quest boolean NOT NULL,
  updated_by text NOT NULL REFERENCES public.users (id),
  updated_at bigint NOT NULL
);

ALTER TABLE public.gauntlet_project_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gauntlet_project_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY gauntlet_project_rules_read ON public.gauntlet_project_rules FOR SELECT TO app_user
  USING (public.can_view_project(project_id));
CREATE POLICY gauntlet_project_rules_insert ON public.gauntlet_project_rules FOR INSERT TO app_user
  WITH CHECK (public.can_manage_task_publication(project_id) AND updated_by = public.current_app_user());
CREATE POLICY gauntlet_project_rules_update ON public.gauntlet_project_rules FOR UPDATE TO app_user
  USING (public.can_manage_task_publication(project_id))
  WITH CHECK (public.can_manage_task_publication(project_id) AND updated_by = public.current_app_user());
GRANT SELECT, INSERT, UPDATE ON public.gauntlet_project_rules TO app_user;

-- Why a pull request is followed: true while only this rule brought it in, so that turning the rule off can
-- forget it. Every row from before this migration named a quest.
ALTER TABLE public.gauntlet_pulls ADD COLUMN by_rule boolean NOT NULL DEFAULT false;
GRANT DELETE ON public.gauntlet_pulls TO app_service;

-- For the webhook: which of these projects asks this GitHub author for a quest. Only a public project can,
-- because an outsider has to be able to read its quests. Its own reviewers are never asked.
CREATE FUNCTION public.gauntlet_quest_required(p_project_ids text[], p_author_provider_user_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT jsonb_build_object('projectId', p.id, 'projectSlug', p.slug)
    FROM public.gauntlet_project_rules r JOIN public.projects p ON p.id = r.project_id
   WHERE r.project_id = ANY (p_project_ids) AND r.require_quest
     AND p.visibility = 'PUBLIC' AND p.status <> 'DRAFT'
     AND NOT EXISTS (
       SELECT 1 FROM public.source_control_identities i
        WHERE i.provider = 'github' AND i.provider_user_id = p_author_provider_user_id
          AND (i.user_id = p.owner_user_id
            OR EXISTS (SELECT 1 FROM public.project_members m
                        WHERE m.project_id = p.id AND m.user_id = i.user_id AND m.role IN ('OWNER', 'ADMIN', 'MAINTAINER', 'REVIEWER'))
            OR EXISTS (SELECT 1 FROM public.org_members o
                        WHERE o.organization_id = p.organization_id AND o.user_id = i.user_id AND o.role IN ('ORG_OWNER', 'ORG_ADMIN'))))
   ORDER BY p.id
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.gauntlet_quest_required(text[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gauntlet_quest_required(text[], text) TO app_service;
