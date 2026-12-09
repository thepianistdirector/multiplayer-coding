-- A merged quest pull request whose Gauntlet passed on GitHub before the merge closes its quest (TD-306).
-- The quest becomes DONE only through its append-only Record (0070): the same evidence, written in the same
-- transaction, so "done" never means less than "merged after a pass by the linked claim holder".
-- The claim stays as history. A superseded or closed quest (tasks.supersession) is never changed.
CREATE FUNCTION public.complete_recorded_quest(p_record_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_record public.quest_records;
BEGIN
  SELECT * INTO v_record FROM public.quest_records WHERE id = p_record_id;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.tasks SET status = 'DONE'
   WHERE id = v_record.task_id AND project_id = v_record.project_id
     AND status IN ('BACKLOG', 'READY', 'CLAIMED', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED')
     AND (supersession IS NULL OR supersession = 'null'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.complete_recorded_quest(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_recorded_quest(text) TO app_service;

-- Records written before this migration close their quests too.
SELECT public.complete_recorded_quest(id) FROM public.quest_records;
