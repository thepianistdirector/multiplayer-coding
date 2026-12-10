-- The author of a merged quest is told (#203 B4). Their Record (0070) is written once per pull request, so
-- this fires once. Nobody who can no longer open the project hears about it.
CREATE FUNCTION public.notify_quest_merged() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  INSERT INTO public.notifications (id, user_id, title, body, read, category, target_url, created_at)
  SELECT 'ntf_merged:' || NEW.id, NEW.user_id, 'Your quest was merged',
         'Pull request #' || NEW.pull_number || ' for "' || t.title || '" was merged in ' || p.name || '.',
         false, 'REVIEW', '/projects/' || p.slug || '/tasks/' || t.id,
         (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint
    FROM public.projects p
    JOIN public.tasks t ON t.id = NEW.task_id AND t.project_id = p.id
   WHERE p.id = NEW.project_id AND p.archived_at IS NULL
     -- user_can_open_project leaves platform admins out; this notice is owed to one, as it is their own work.
     AND (public.user_can_open_project(p, NEW.user_id)
       OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.user_id AND u.is_platform_admin))
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.notify_quest_merged() FROM PUBLIC, app_user, app_service;

CREATE TRIGGER quest_records_notify_author AFTER INSERT ON public.quest_records
FOR EACH ROW EXECUTE FUNCTION public.notify_quest_merged();
