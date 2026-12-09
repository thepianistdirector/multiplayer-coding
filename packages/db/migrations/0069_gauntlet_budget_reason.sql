-- Gauntlet size overrun (#137, owner decision 2026-12-09): going over a quest's line budget warns the
-- reviewer instead of bouncing. A maintainer may accept a quest above its size type in plan review by
-- raising its budget with a one-line reason; readers show the budget with that reason.
ALTER TABLE public.quest_gauntlet_settings
  ADD COLUMN budget_reason text
  CHECK (budget_reason IS NULL OR (char_length(budget_reason) BETWEEN 1 AND 200 AND budget_reason !~ '[\r\n]'));

-- The service-side quest context carries the reason so the check run can name it.
CREATE OR REPLACE FUNCTION public.gauntlet_quest_context(p_task_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'taskId', t.id,
    'projectId', t.project_id,
    'projectSlug', p.slug,
    'projectVisibility', p.visibility,
    'repositoryId', t.fields->>'repositoryId',
    'allowedPaths', COALESCE(t.fields->'allowedPaths', '[]'::jsonb),
    'prohibitedPaths', COALESCE(t.fields->'prohibitedPaths', '[]'::jsonb),
    'status', t.status,
    'superseded', t.supersession IS NOT NULL AND t.supersession <> 'null'::jsonb,
    'publicationState', COALESCE((SELECT e.state FROM public.task_publication_entries e WHERE e.task_id = t.id), 'LEGACY_UNREVIEWED'),
    'settings', (SELECT jsonb_build_object('sizeClass', s.size_class, 'maxChangedLines', s.max_changed_lines, 'budgetReason', s.budget_reason)
                 FROM public.quest_gauntlet_settings s WHERE s.task_id = t.id),
    'claimUserId', t.claim->>'userId',
    'holderName', (SELECT u.display_name FROM public.users u WHERE u.id = t.claim->>'userId'),
    'holderProviderUserId', (SELECT i.provider_user_id FROM public.source_control_identities i
                             WHERE i.user_id = t.claim->>'userId' AND i.provider = 'github'))
  FROM public.tasks t JOIN public.projects p ON p.id = t.project_id
  WHERE t.id = p_task_id
$$;
