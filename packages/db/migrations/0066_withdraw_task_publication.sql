-- Withdraw a plan submission that can no longer publish (design: issue #128, revision 3 and its Y1 addendum).
-- The submission, its poll and its tasks are closed as history; entries keep their bindings so every
-- existing visibility and immutability rule keeps working. Only the guarded function below can withdraw.
ALTER TABLE public.task_publications DROP CONSTRAINT IF EXISTS task_publications_status_check;
ALTER TABLE public.task_publications ADD CONSTRAINT task_publications_status_check
  CHECK (status IN ('SUBMITTED', 'REVIEWED', 'PUBLISHED', 'REJECTED', 'WITHDRAWN'));
ALTER TABLE public.task_publications ADD COLUMN withdrawn jsonb NULL;
ALTER TABLE public.task_publications ADD CONSTRAINT task_publications_withdrawn_pair
  CHECK ((status = 'WITHDRAWN') = (withdrawn IS NOT NULL));

CREATE FUNCTION public.guard_task_publication_withdrawal() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'WITHDRAWN' OR NEW.withdrawn IS NOT NULL THEN
      RAISE EXCEPTION 'Use the guarded withdrawal function' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'WITHDRAWN' THEN
    IF (NEW.status, NEW.review, NEW.review_attempt, NEW.withdrawn, NEW.published_at)
       IS DISTINCT FROM (OLD.status, OLD.review, OLD.review_attempt, OLD.withdrawn, OLD.published_at) THEN
      RAISE EXCEPTION 'A withdrawn task publication is final' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.status = 'WITHDRAWN' OR NEW.withdrawn IS NOT NULL)
     AND current_user::regrole <> (SELECT relowner FROM pg_class WHERE oid = TG_RELID) THEN
    RAISE EXCEPTION 'Use the guarded withdrawal function' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_task_publication_withdrawal() FROM PUBLIC;
CREATE TRIGGER task_publication_withdrawal BEFORE INSERT OR UPDATE ON public.task_publications
FOR EACH ROW EXECUTE FUNCTION public.guard_task_publication_withdrawal();

-- Y1: entries bound to a withdrawn publication keep their identity, state, visibility and bindings,
-- and no entry can be bound to a withdrawn publication afterwards. The referenced publications are
-- share-locked first, so a binding that overlaps a withdrawal waits for it and then sees WITHDRAWN, and a
-- withdrawal that starts after the binding sees the extra entry. Definer so row security cannot skip the lock.
CREATE FUNCTION public.guard_withdrawn_publication_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.task_id, NEW.project_id, NEW.state, NEW.poll_visible, NEW.publication_id, NEW.proposal_id)
       IS NOT DISTINCT FROM (OLD.task_id, OLD.project_id, OLD.state, OLD.poll_visible, OLD.publication_id, OLD.proposal_id) THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.task_publications
    WHERE id = NEW.publication_id OR (TG_OP = 'UPDATE' AND id = OLD.publication_id)
    ORDER BY id FOR SHARE;
  IF EXISTS (SELECT 1 FROM public.task_publications WHERE status = 'WITHDRAWN'
             AND (id = NEW.publication_id OR (TG_OP = 'UPDATE' AND id = OLD.publication_id))) THEN
    RAISE EXCEPTION 'Entries of a withdrawn task publication are final' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_withdrawn_publication_entry() FROM PUBLIC;
CREATE TRIGGER withdrawn_publication_entry BEFORE INSERT OR UPDATE ON public.task_publication_entries
FOR EACH ROW EXECUTE FUNCTION public.guard_withdrawn_publication_entry();

CREATE FUNCTION public.withdraw_task_publication_guarded(
  p_project_id text, p_publication_id text, p_reason text
) RETURNS SETOF public.task_publications
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor text := public.current_app_user();
  v_reason text := btrim(p_reason);
  v_proposal_id text;
  v_poll public.proposals;
  v_plan public.task_publications;
BEGIN
  IF v_actor IS NULL OR NOT public.can_manage_task_publication(p_project_id) THEN
    RAISE EXCEPTION 'Task create capability is required' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL OR v_reason = '' OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Give a reason of 1 to 500 characters' USING ERRCODE = '22001';
  END IF;
  -- The poll binding is immutable, so it can be read before any lock; then lock the poll first, as
  -- governance does, and the publication second.
  SELECT proposal_id INTO v_proposal_id FROM public.task_publications
    WHERE id = p_publication_id AND project_id = p_project_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task publication not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_poll FROM public.proposals WHERE id = v_proposal_id AND project_id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task publication binding is inconsistent' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_plan FROM public.task_publications
    WHERE id = p_publication_id AND project_id = p_project_id FOR UPDATE;
  IF v_plan.status = 'WITHDRAWN' THEN
    IF v_plan.withdrawn->>'reason' IS DISTINCT FROM v_reason THEN
      RAISE EXCEPTION 'This submission was already withdrawn with another reason' USING ERRCODE = '23505';
    END IF;
    RETURN NEXT v_plan; RETURN;
  END IF;
  IF ((v_plan.status = 'SUBMITTED' AND v_plan.review->>'status' IN ('CHANGES_REQUESTED', 'FAILED'))
      OR v_plan.status = 'REJECTED') IS NOT TRUE THEN
    RAISE EXCEPTION 'Only a submission whose review requested changes or failed, or a rejected plan, can be withdrawn'
      USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.task_publication_entries e LEFT JOIN public.tasks t ON t.id = e.task_id
             WHERE e.publication_id = v_plan.id
               AND (e.project_id <> p_project_id OR e.proposal_id IS DISTINCT FROM v_poll.id
                    OR t.id IS NULL OR t.project_id <> p_project_id)) THEN
    RAISE EXCEPTION 'Task publication binding is inconsistent' USING ERRCODE = '22023';
  END IF;
  -- The bound entries must be exactly the frozen submission's tasks: none missing, none extra.
  IF (SELECT array_agg(task_id COLLATE "C" ORDER BY task_id COLLATE "C") FROM public.task_publication_entries
      WHERE publication_id = v_plan.id)
     IS DISTINCT FROM
     (SELECT array_agg(item->>'taskId' COLLATE "C" ORDER BY item->>'taskId' COLLATE "C")
      FROM jsonb_array_elements(v_plan.request->'snapshot'->'tasks') item) THEN
    RAISE EXCEPTION 'Task publication binding is inconsistent' USING ERRCODE = '22023';
  END IF;
  UPDATE public.task_publication_entries SET poll_visible = false WHERE publication_id = v_plan.id;
  IF v_poll.status IN ('DRAFT', 'DISCUSSION', 'VOTING', 'DEFERRED') THEN
    UPDATE public.proposals SET status = 'CANCELLED' WHERE id = v_poll.id AND project_id = p_project_id;
  END IF;
  UPDATE public.tasks SET status = 'CANCELLED'
    WHERE project_id = p_project_id AND status NOT IN ('DONE', 'CANCELLED')
      AND id IN (SELECT task_id FROM public.task_publication_entries WHERE publication_id = v_plan.id);
  RETURN QUERY UPDATE public.task_publications SET status = 'WITHDRAWN', withdrawn = jsonb_build_object(
      'by', v_actor, 'at', (extract(epoch FROM clock_timestamp()) * 1000)::bigint, 'reason', v_reason)
    WHERE id = v_plan.id RETURNING *;
END $$;
REVOKE ALL ON FUNCTION public.withdraw_task_publication_guarded(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.withdraw_task_publication_guarded(text, text, text) TO app_user;
