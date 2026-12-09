-- A merged quest pull request whose Gauntlet passed on GitHub before the merge closes its quest (TD-306).
-- Writing the Record (0070) moves its quest to DONE in the same transaction, through this trigger, whatever
-- server version writes it. The Record path never marks done on less evidence than the Record itself; the
-- execution review path (reviewPullRequest) remains the other way to DONE. The claim stays as history.
-- A superseded or closed quest is never changed: supersession must be SQL NULL, as guard_task_supersession (0040)
-- freezes any other value, and an update it refused would roll back the Record.
CREATE FUNCTION public.complete_recorded_quest() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  UPDATE public.tasks SET status = 'DONE'
   WHERE id = NEW.task_id AND project_id = NEW.project_id
     AND status IN ('BACKLOG', 'READY', 'CLAIMED', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED')
     AND supersession IS NULL;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.complete_recorded_quest() FROM PUBLIC;

CREATE TRIGGER quest_records_complete_quest AFTER INSERT ON public.quest_records
FOR EACH ROW EXECUTE FUNCTION public.complete_recorded_quest();

-- Records written before this migration close their quests too; later ones go through the trigger.
UPDATE public.tasks t SET status = 'DONE'
  FROM public.quest_records r
 WHERE t.id = r.task_id AND t.project_id = r.project_id
   AND t.status IN ('BACKLOG', 'READY', 'CLAIMED', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED')
   AND t.supersession IS NULL;
