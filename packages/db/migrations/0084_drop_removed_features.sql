-- Drops what only removed features used (#203): chat channels, messages and mentions, follows, quest
-- questions, project needs, releases, runners, jam entries, join links, spend logs and unread revision tables.
-- Tables that live functions still read (organizations, invites, runs and pledges, jams, old sign-in) stay.

-- Each new member was stamped with a chat read position.
DROP TRIGGER channel_history_member_insert ON public.project_members;
DROP TRIGGER channel_history_member_immutable ON public.project_members;
ALTER TABLE public.project_members DROP COLUMN message_join_position;

-- A notification could point at a chat message, and was hidden from anyone who had since left the
-- project. Nothing would hide it without these columns, so those notifications go with the chat.
-- The owner reads past row-level security only while it is not forced.
ALTER TABLE public.notifications NO FORCE ROW LEVEL SECURITY;
DELETE FROM public.notifications WHERE mention_message_id IS NOT NULL OR reply_message_id IS NOT NULL;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;
DROP POLICY notifications_live_mention ON public.notifications;
DROP POLICY notifications_live_reply ON public.notifications;
DROP TRIGGER guard_mention_notification ON public.notifications;
DROP TRIGGER guard_reply_notification ON public.notifications;
ALTER TABLE public.notifications
  DROP CONSTRAINT notifications_mention_category,
  DROP CONSTRAINT notifications_reply_category,
  DROP COLUMN mention_message_id,
  DROP COLUMN reply_message_id;

-- These tables stay for now and are empty.
ALTER TABLE public.runs DROP CONSTRAINT runs_runner_id_fkey;
ALTER TABLE public.pledges DROP CONSTRAINT pledges_runner_id_fkey;
ALTER TABLE public.leases DROP CONSTRAINT leases_runner_id_fkey;

-- A new project no longer gets four chat channels. The arguments are unchanged, so the app that is
-- running while this applies keeps working.
CREATE OR REPLACE FUNCTION public.create_project_guarded(p_id text, p_organization_id text, p_slug text, p_name text, p_tagline text, p_description_markdown text, p_visibility text, p_kind text, p_license_spdx text, p_category text, p_actor_id text, p_credit_account_id text, p_channel_ids text[], p_audit_id text)
 RETURNS SETOF projects
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_now bigint := (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_phase text := public.project_pricing_phase();
  v_max numeric;
  v_used integer;
  v_project public.projects%ROWTYPE;
BEGIN
  IF v_phase IS NULL OR v_phase NOT IN ('BETA', 'AFTER_BETA') THEN
    RAISE EXCEPTION 'invalid project pricing phase' USING ERRCODE = '22023';
  END IF;
  IF p_actor_id IS DISTINCT FROM public.current_app_user()
     OR p_visibility NOT IN ('PUBLIC','UNLISTED','PRIVATE')
     OR p_kind NOT IN ('OPEN_SOURCE','COMMUNITY_JAM','PRIVATE_COMMERCIAL') THEN
    RAISE EXCEPTION 'project creation denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id = p_actor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project creation denied' USING ERRCODE = '42501';
  END IF;
  IF p_organization_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.org_members om
     WHERE om.organization_id = p_organization_id AND om.user_id = p_actor_id
  ) THEN
    RAISE EXCEPTION 'project organization denied' USING ERRCODE = '42501';
  END IF;
  IF v_phase = 'AFTER_BETA' AND p_visibility <> 'PUBLIC' THEN
    v_max := COALESCE(public.user_numeric_entitlement(
      p_actor_id, 'max_owned_active_projects', v_now
    ), 3);
    SELECT pg_catalog.count(*)::integer INTO v_used FROM public.projects p
     WHERE p.owner_user_id = p_actor_id AND p.status = 'ACTIVE' AND p.archived_at IS NULL;
    IF v_used >= v_max THEN
      RAISE EXCEPTION 'owned active project quota exceeded'
        USING ERRCODE = 'P0001', DETAIL = 'used=' || v_used || ',max=' || v_max;
    END IF;
  END IF;
  INSERT INTO public.projects(
    id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
    visibility, kind, status, license_spdx, cover_object_key, category, created_at, archived_at, beta_free
  ) VALUES (
    p_id, p_organization_id, p_actor_id, p_slug, p_name, p_tagline,
    p_description_markdown, p_visibility, p_kind, 'ACTIVE', p_license_spdx,
    NULL, p_category, v_now, NULL, p_visibility = 'PUBLIC' AND v_phase = 'BETA'
  ) RETURNING * INTO v_project;
  INSERT INTO public.project_members(project_id, user_id, role, sponsored, created_at)
  VALUES (p_id, p_actor_id, 'OWNER', false, v_now);
  INSERT INTO public.credit_accounts(id, owner_type, owner_id, balance_micro)
  VALUES (p_credit_account_id, 'project', p_id, 0);
  INSERT INTO public.audit_log(id, actor_user_id, action, entity_type, entity_id, created_at)
  VALUES (p_audit_id, p_actor_id, 'project.create', 'project', p_id, v_now);
  RETURN NEXT v_project;
END
$function$;

DROP FUNCTION public.create_task_question_guarded(p_slug text, p_id text, p_input jsonb);
DROP FUNCTION public.lock_message_thread(p_project text, p_root text, p_write boolean);
DROP FUNCTION public.lookup_channel_by_id(p_id text);
DROP FUNCTION public.lookup_pull_by_id(p_id text);
DROP FUNCTION public.lookup_runner_by_id(p_id text);
DROP FUNCTION public.lookup_runner_for_actor(p_id text);
DROP FUNCTION public.lookup_runner_for_lease_token(p_token_hash text, p_runner_id text);
DROP FUNCTION public.post_thread_reply(p_project text, p_root text, p_id text, p_body text, p_nonce text, p_created bigint);

DROP TABLE
  public.channel_read_states,
  public.channels,
  public.credit_ledger,
  public.follows,
  public.jam_scores,
  public.jam_submissions,
  public.jam_tracks,
  public.message_mentions,
  public.message_reaction_versions,
  public.message_reactions,
  public.messages,
  public.project_join_links,
  public.project_message_counters,
  public.project_needs,
  public.proposal_revisions,
  public.provider_spend,
  public.pulls,
  public.releases,
  public.run_events,
  public.runners,
  public.task_question_decisions,
  public.task_questions,
  public.task_revisions,
  public.thread_subscriptions;

DROP FUNCTION public.advance_channel_read(p_project text, p_channel text, p_message text);
DROP FUNCTION public.audit_pull_review_transition();
DROP FUNCTION public.channel_history_member_immutable();
DROP FUNCTION public.channel_history_member_insert();
DROP FUNCTION public.channel_history_message_immutable();
DROP FUNCTION public.channel_history_message_insert();
DROP FUNCTION public.check_channel_nonce_scope(p_channel text, p_nonce text);
DROP FUNCTION public.deny_credit_ledger_mutation();
DROP FUNCTION public.deny_run_event_mutation();
DROP FUNCTION public.find_created_project_need_guarded(p_project_id text, p_request_key text);
DROP FUNCTION public.guard_mention_notification();
DROP FUNCTION public.guard_message_thread();
DROP FUNCTION public.guard_reply_notification();
DROP FUNCTION public.insert_join_request_guarded(p_id text, p_user_id text, p_project_id text, p_message text, p_token_hash text);
DROP FUNCTION public.insert_join_request_via_link(p_token_hash text, p_id text, p_user_id text, p_project_id text, p_message text, p_created_at bigint, p_now bigint);
DROP FUNCTION public.invalidate_message_mentions();
DROP FUNCTION public.join_project_by_link(p_token_hash text, p_user_id text, p_now bigint, p_created_at bigint);
DROP FUNCTION public.live_thread_root(p_root text, p_project text, p_channel text);
DROP FUNCTION public.lock_message_mentions();
DROP FUNCTION public.lookup_project_by_join_link(p_token_hash text, p_now bigint);
DROP FUNCTION public.message_reaction_changed();
DROP FUNCTION public.mint_project_join_link(p_id text, p_project_id text, p_actor_id text, p_created_at bigint, p_expires_at bigint);
DROP FUNCTION public.project_need_destination_readable(p_project_id text, p_kind text, p_id text, p_anonymous boolean);
DROP FUNCTION public.readable_mention_notification(p_message text);
DROP FUNCTION public.readable_reply_notification(p_reply text);
DROP FUNCTION public.record_task_question_decision_guarded(p_slug text, p_question text, p_id text, p_input jsonb);
DROP FUNCTION public.revoke_project_join_link(p_id text, p_project_id text, p_actor_id text, p_revoked_at bigint);
DROP FUNCTION public.runner_append_run_event(p_id text, p_run_id text, p_type text, p_body text, p_created_at bigint, p_token_hash text);
DROP FUNCTION public.runner_insert_pull(p_run_id text, p_id text, p_project_id text, p_number bigint, p_title text, p_draft boolean, p_state text, p_html_url text, p_token_hash text);
DROP FUNCTION public.save_message_mentions();
DROP FUNCTION public.set_message_reaction(p_project text, p_channel text, p_message text, p_key text, p_active boolean);
DROP FUNCTION public.set_thread_subscription(p_project text, p_root text, p_active boolean);
DROP FUNCTION public.task_question_citation(p_decision text);
DROP FUNCTION public.task_question_scope(p_project text, p_task text, p_channel text);
DROP FUNCTION public.write_project_need_guarded(p_project_id text, p_operation text, p_need_id text, p_request_key text, p_expected integer, p_content jsonb, p_status text);

-- Helpers of chat, needs and quest questions that never named a table.
DROP FUNCTION public.can_configure_project_needs(text);
DROP FUNCTION public.message_mention_candidates(text);
DROP FUNCTION public.normalize_project_need_content(jsonb);
DROP FUNCTION public.task_question_authority(text, boolean);
DROP FUNCTION public.thread_url_component(text);
