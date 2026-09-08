-- Replies share message identity, channel-wide nonce uniqueness and arrival allocation.
ALTER TABLE public.messages ADD COLUMN thread_root_id text;
ALTER TABLE public.messages ADD CONSTRAINT messages_thread_scope_fk FOREIGN KEY(thread_root_id,project_id,channel_id) REFERENCES public.messages(id,project_id,channel_id) ON DELETE CASCADE;
CREATE INDEX messages_thread_page ON public.messages(project_id,channel_id,thread_root_id,created_at,id COLLATE "C") WHERE deleted_at IS NULL;
CREATE INDEX messages_root_page ON public.messages(project_id,channel_id,created_at,id COLLATE "C") WHERE deleted_at IS NULL AND thread_root_id IS NULL;
CREATE INDEX messages_root_arrival ON public.messages(project_id,channel_id,arrival_position) WHERE deleted_at IS NULL AND thread_root_id IS NULL;
CREATE TABLE public.thread_subscriptions (
 root_message_id text NOT NULL, project_id text NOT NULL, channel_id text NOT NULL, user_id text NOT NULL,
 PRIMARY KEY(root_message_id,user_id),
 FOREIGN KEY(root_message_id,project_id,channel_id) REFERENCES public.messages(id,project_id,channel_id) ON DELETE CASCADE,
 FOREIGN KEY(project_id,user_id) REFERENCES public.project_members(project_id,user_id) ON DELETE CASCADE
);
ALTER TABLE public.thread_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.thread_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ADD COLUMN reply_message_id text REFERENCES public.messages(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX notifications_reply_recipient ON public.notifications(reply_message_id,user_id) WHERE reply_message_id IS NOT NULL;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_reply_category CHECK(reply_message_id IS NULL OR category IS NOT DISTINCT FROM 'REPLY');

-- Definer avoids recursive messages RLS while revealing only a boolean for a scoped root.
CREATE FUNCTION public.live_thread_root(p_root text,p_project text,p_channel text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.can_read_project_content(p_project) AND EXISTS(SELECT 1 FROM public.messages WHERE id=p_root AND project_id=p_project AND channel_id=p_channel AND thread_root_id IS NULL AND deleted_at IS NULL)
$$;
CREATE POLICY messages_live_thread ON public.messages AS RESTRICTIVE FOR SELECT TO app_user
 USING(thread_root_id IS NULL OR public.live_thread_root(thread_root_id,project_id,channel_id));
CREATE POLICY thread_subscriptions_read ON public.thread_subscriptions FOR SELECT TO app_user
 USING(user_id=public.current_app_user() AND public.live_thread_root(root_message_id,project_id,channel_id));
CREATE FUNCTION public.readable_reply_notification(p_reply text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.messages m JOIN public.project_members pm ON pm.project_id=m.project_id AND pm.user_id=public.current_app_user()
 WHERE m.id=p_reply AND m.thread_root_id IS NOT NULL AND m.deleted_at IS NULL AND public.live_thread_root(m.thread_root_id,m.project_id,m.channel_id))
$$;
CREATE POLICY notifications_live_reply ON public.notifications AS RESTRICTIVE FOR ALL TO app_user
 USING(reply_message_id IS NULL OR public.readable_reply_notification(reply_message_id))
 WITH CHECK(reply_message_id IS NULL OR public.readable_reply_notification(reply_message_id));

CREATE FUNCTION public.guard_message_thread() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.thread_root_id IS DISTINCT FROM OLD.thread_root_id OR NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.channel_id IS DISTINCT FROM OLD.channel_id OR (OLD.thread_root_id IS NOT NULL AND NEW.id IS DISTINCT FROM OLD.id)) THEN
  RAISE EXCEPTION 'Message scope is immutable' USING ERRCODE='23514';
 END IF;
 IF TG_OP='INSERT' AND NEW.thread_root_id IS NOT NULL THEN
  -- Only the narrowly granted definer writer may insert replies; ordinary roots remain compatible.
  IF current_user<>pg_catalog.pg_get_userbyid((SELECT relowner FROM pg_catalog.pg_class WHERE oid='public.messages'::regclass)) THEN RAISE EXCEPTION 'Use post_thread_reply' USING ERRCODE='42501'; END IF;
  IF NEW.id=NEW.thread_root_id OR NOT EXISTS(SELECT 1 FROM public.messages m WHERE m.id=NEW.thread_root_id AND m.project_id=NEW.project_id AND m.channel_id=NEW.channel_id AND m.thread_root_id IS NULL AND m.deleted_at IS NULL) THEN
   RAISE EXCEPTION 'Invalid thread root' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_message_thread BEFORE INSERT OR UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION public.guard_message_thread();

-- All thread mutations use project -> current members (sorted) -> org actor -> root.
-- Project serialization also makes unsubscribe linearizable against reply fan-out.
-- Holding all current membership rows before root/subscriptions prevents removal from
-- committing between recipient eligibility and notification insertion.
CREATE FUNCTION public.lock_message_thread(p_project text,p_root text,p_write boolean) RETURNS public.messages
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor text:=public.current_app_user(); v_root public.messages;
BEGIN
 PERFORM 1 FROM public.projects WHERE id=p_project FOR UPDATE;
 IF NOT FOUND OR NOT public.can_read_project_content(p_project) THEN RAISE EXCEPTION 'Thread not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM public.project_members WHERE project_id=p_project ORDER BY user_id COLLATE "C" FOR SHARE;
 PERFORM 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id WHERE p.id=p_project AND m.user_id=v_actor FOR SHARE OF m;
 IF NOT EXISTS(SELECT 1 FROM public.project_members WHERE project_id=p_project AND user_id=v_actor) THEN RAISE EXCEPTION 'Current membership required' USING ERRCODE='42501'; END IF;
 IF p_write AND (NOT EXISTS(SELECT 1 FROM public.users WHERE id=v_actor AND username_claimed_at IS NOT NULL) OR NOT (
  EXISTS(SELECT 1 FROM public.project_members WHERE project_id=p_project AND user_id=v_actor AND role IN ('OWNER','ADMIN','MAINTAINER','REVIEWER','BUILDER','MEMBER')) OR
  EXISTS(SELECT 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id WHERE p.id=p_project AND m.user_id=v_actor AND m.role IN ('ORG_OWNER','ORG_ADMIN','ORG_MEMBER'))
 )) THEN RAISE EXCEPTION 'Current membership with channel.write and claimed username required' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_root FROM public.messages WHERE id=p_root AND project_id=p_project AND thread_root_id IS NULL AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Thread not found' USING ERRCODE='P0002'; END IF;
 RETURN v_root;
END $$;
CREATE FUNCTION public.set_thread_subscription(p_project text,p_root text,p_active boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_root public.messages;
BEGIN
 IF p_active IS NULL THEN RAISE EXCEPTION 'Invalid subscription' USING ERRCODE='22023'; END IF;
 v_root:=public.lock_message_thread(p_project,p_root,false);
 IF p_active THEN INSERT INTO public.thread_subscriptions(root_message_id,project_id,channel_id,user_id) VALUES(v_root.id,v_root.project_id,v_root.channel_id,public.current_app_user()) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM public.thread_subscriptions WHERE root_message_id=v_root.id AND user_id=public.current_app_user(); END IF;
END $$;
CREATE FUNCTION public.thread_url_component(p_value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT COALESCE(string_agg(CASE WHEN (b BETWEEN 48 AND 57) OR (b BETWEEN 65 AND 90) OR (b BETWEEN 97 AND 122) OR b IN (45,46,95,126) THEN chr(b) ELSE '%'||upper(lpad(to_hex(b),2,'0')) END,'' ORDER BY n),'')
 FROM (SELECT n,get_byte(convert_to(p_value,'UTF8'),n) AS b FROM generate_series(0,octet_length(convert_to(p_value,'UTF8'))-1) n) bytes
$$;
CREATE FUNCTION public.post_thread_reply(p_project text,p_root text,p_id text,p_body text,p_nonce text,p_created bigint) RETURNS public.messages
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_root public.messages; v_reply public.messages; v_actor text:=public.current_app_user(); v_slug text;
BEGIN
 IF p_nonce IS NULL OR length(btrim(p_nonce,E' \t\n\r\f'||chr(11)))=0 OR length(p_nonce)>200 THEN RAISE EXCEPTION 'Invalid thread nonce' USING ERRCODE='22023'; END IF;
 v_root:=public.lock_message_thread(p_project,p_root,true);
 SELECT * INTO v_reply FROM public.messages WHERE channel_id=v_root.channel_id AND nonce=p_nonce;
 IF FOUND THEN
  IF v_reply.thread_root_id IS DISTINCT FROM v_root.id OR v_reply.author_user_id IS DISTINCT FROM v_actor THEN RAISE EXCEPTION 'Message nonce already used' USING ERRCODE='23505', DETAIL='THREAD_NONCE_SCOPE'; END IF;
  RETURN v_reply;
 END IF;
 IF p_body IS NULL OR length(btrim(p_body,E' \t\n\r\f'||chr(11)))=0 OR length(p_body)>10000 OR p_id IS NULL OR length(p_id)=0 OR length(p_id)>300 OR p_created IS NULL OR p_created<0 OR p_created>9007199254740991 THEN RAISE EXCEPTION 'Invalid thread reply' USING ERRCODE='22023'; END IF;
 INSERT INTO public.messages(id,project_id,channel_id,thread_root_id,author_user_id,author_type,body,nonce,created_at,deleted_at)
 VALUES(p_id,p_project,v_root.channel_id,v_root.id,v_actor,'HUMAN',p_body,p_nonce,p_created,NULL)
 ON CONFLICT(channel_id,nonce) DO NOTHING RETURNING * INTO v_reply;
 IF NOT FOUND THEN
  SELECT * INTO v_reply FROM public.messages WHERE channel_id=v_root.channel_id AND nonce=p_nonce;
  IF v_reply.id IS NULL OR v_reply.thread_root_id IS DISTINCT FROM v_root.id OR v_reply.author_user_id IS DISTINCT FROM v_actor THEN RAISE EXCEPTION 'Message nonce already used' USING ERRCODE='23505', DETAIL='THREAD_NONCE_SCOPE'; END IF;
  RETURN v_reply;
 END IF;
 SELECT slug INTO v_slug FROM public.projects WHERE id=p_project;
 INSERT INTO public.notifications(id,user_id,title,body,read,category,target_url,reply_message_id,created_at)
 SELECT 'ntf_'||replace(gen_random_uuid()::text,'-',''),s.user_id,'New thread reply','A thread you follow has a new reply.',false,'REPLY',
 '/p/'||public.thread_url_component(v_slug)||'/threads/'||public.thread_url_component(v_root.id)||'?reply='||public.thread_url_component(v_reply.id)||'#message-'||public.thread_url_component(v_reply.id),v_reply.id,p_created
 FROM public.thread_subscriptions s JOIN public.project_members pm ON pm.project_id=s.project_id AND pm.user_id=s.user_id
 WHERE s.root_message_id=v_root.id AND s.user_id<>v_actor ON CONFLICT DO NOTHING;
 RETURN v_reply;
END $$;

-- Typed notification targets cannot be detached to outlive their current-access guard.
CREATE FUNCTION public.guard_reply_notification() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' AND NEW.reply_message_id IS NOT NULL AND current_user<>pg_catalog.pg_get_userbyid((SELECT relowner FROM pg_catalog.pg_class WHERE oid='public.notifications'::regclass)) THEN
  RAISE EXCEPTION 'Use post_thread_reply' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' AND (OLD.reply_message_id IS NOT NULL OR NEW.reply_message_id IS NOT NULL) AND
  (NEW.reply_message_id IS DISTINCT FROM OLD.reply_message_id OR NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.category IS DISTINCT FROM OLD.category OR NEW.target_url IS DISTINCT FROM OLD.target_url OR NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body) THEN
  RAISE EXCEPTION 'Reply notification target is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_reply_notification BEFORE INSERT OR UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.guard_reply_notification();
-- A wrong nonce context remains recognizable even if its reply root was deleted.
-- No body or target identity is returned through this collision-only boundary.
CREATE FUNCTION public.check_channel_nonce_scope(p_channel text,p_nonce text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_project text; v_message public.messages;
BEGIN
 SELECT project_id INTO v_project FROM public.channels WHERE id=p_channel;
 IF NOT FOUND OR NOT public.can_read_project_content(v_project) THEN RAISE EXCEPTION 'Channel not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO v_message FROM public.messages WHERE channel_id=p_channel AND nonce=p_nonce;
 IF FOUND AND (v_message.thread_root_id IS NOT NULL OR v_message.author_user_id IS DISTINCT FROM public.current_app_user()) THEN
  RAISE EXCEPTION 'Message nonce already used' USING ERRCODE='23505',DETAIL='THREAD_NONCE_SCOPE';
 END IF;
END $$;

-- Reuse reaction authority; guard live roots before the existing target lock.
CREATE OR REPLACE FUNCTION public.set_message_reaction(p_project text,p_channel text,p_message text,p_key text,p_active boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor text:=public.current_app_user();
BEGIN
 IF p_message IS NULL OR length(p_message)=0 OR length(p_message)>300 OR p_key IS NULL
  OR p_key NOT IN ('like','heart','celebrate','rocket','eyes','idea') OR p_active IS NULL THEN
  RAISE EXCEPTION 'Invalid message reaction' USING ERRCODE='22023';
 END IF;
 -- Freeze project visibility/org binding, then current authority, then the target.
 -- Shared project/member locks let different users react concurrently; the message
 -- lock serializes versions and opposite intents without touching message fields.
 PERFORM 1 FROM public.projects p WHERE p.id=p_project FOR SHARE;
 IF NOT FOUND OR NOT public.can_read_project_content(p_project) THEN
  RAISE EXCEPTION 'Channel not found' USING ERRCODE='P0002';
 END IF;
 PERFORM 1 FROM public.project_members m WHERE m.project_id=p_project AND m.user_id=v_actor FOR SHARE;
 PERFORM 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id
  WHERE p.id=p_project AND m.user_id=v_actor FOR SHARE OF m;
 IF NOT public.can_read_project_content(p_project) THEN RAISE EXCEPTION 'Channel not found' USING ERRCODE='P0002'; END IF;
 IF v_actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.project_members m WHERE m.project_id=p_project AND m.user_id=v_actor)
  OR NOT (
   EXISTS(SELECT 1 FROM public.project_members m WHERE m.project_id=p_project AND m.user_id=v_actor AND m.role IN ('OWNER','ADMIN','MAINTAINER','REVIEWER','BUILDER','MEMBER'))
   OR EXISTS(SELECT 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id WHERE p.id=p_project AND m.user_id=v_actor AND m.role IN ('ORG_OWNER','ORG_ADMIN','ORG_MEMBER'))
  ) THEN RAISE EXCEPTION 'Current membership with channel.write required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.messages root JOIN public.messages target ON target.thread_root_id=root.id
  WHERE target.id=p_message AND target.project_id=p_project AND target.channel_id=p_channel AND root.deleted_at IS NULL AND root.thread_root_id IS NULL FOR SHARE OF root;
 PERFORM 1 FROM public.messages m WHERE m.id=p_message AND m.project_id=p_project AND m.channel_id=p_channel AND m.deleted_at IS NULL AND (m.thread_root_id IS NULL OR public.live_thread_root(m.thread_root_id,m.project_id,m.channel_id)) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE='P0002'; END IF;
 IF p_active THEN
  INSERT INTO public.message_reactions(message_id,project_id,channel_id,user_id,reaction_key)
  VALUES(p_message,p_project,p_channel,v_actor,p_key) ON CONFLICT DO NOTHING;
 ELSE
  DELETE FROM public.message_reactions WHERE message_id=p_message AND user_id=v_actor AND reaction_key=p_key;
 END IF;
END $$;


-- Channel unread and acknowledgement concern roots only. Replies retain global
-- arrival positions but reach subscribers through independent REPLY inbox state.
CREATE OR REPLACE FUNCTION public.advance_channel_read(p_project text,p_channel text,p_message text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor text:=public.current_app_user(); v_baseline bigint; v_position bigint;
BEGIN
  IF NOT public.can_read_project_content(p_project)
     OR NOT EXISTS(SELECT 1 FROM public.channels c WHERE c.id=p_channel AND c.project_id=p_project) THEN
    RAISE EXCEPTION 'Channel not found' USING ERRCODE='P0002';
  END IF;
  SELECT message_join_position INTO v_baseline FROM public.project_members
  WHERE project_id=p_project AND user_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Current membership required' USING ERRCODE='42501'; END IF;
  SELECT arrival_position INTO v_position FROM public.messages
  WHERE id=p_message AND project_id=p_project AND channel_id=p_channel AND thread_root_id IS NULL AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE='P0002'; END IF;
  IF v_position<=v_baseline THEN RETURN; END IF;
  INSERT INTO public.channel_read_states(project_id,user_id,channel_id,read_through,updated_at)
  VALUES(p_project,v_actor,p_channel,v_position,(extract(epoch FROM clock_timestamp())*1000)::bigint)
  ON CONFLICT(user_id,channel_id) DO UPDATE SET read_through=EXCLUDED.read_through,updated_at=EXCLUDED.updated_at
  WHERE channel_read_states.read_through<EXCLUDED.read_through;
END $$;

-- Restrict inherited default ACLs on every new function/table, including hosted roles.
DO $$
DECLARE target record; grantee_sql text;
BEGIN
 FOR target IN SELECT DISTINCT c.relname,a.grantee FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a WHERE c.oid='public.thread_subscriptions'::regclass AND a.grantee<>c.relowner LOOP
 grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
 EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s',target.relname,grantee_sql);
 END LOOP;
 FOR target IN SELECT DISTINCT p.oid::regprocedure AS signature,a.grantee FROM pg_catalog.pg_proc p CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE p.oid IN ('public.live_thread_root(text,text,text)'::regprocedure,'public.readable_reply_notification(text)'::regprocedure,'public.thread_url_component(text)'::regprocedure,'public.guard_message_thread()'::regprocedure,'public.guard_reply_notification()'::regprocedure,'public.check_channel_nonce_scope(text,text)'::regprocedure,'public.lock_message_thread(text,text,boolean)'::regprocedure,'public.set_thread_subscription(text,text,boolean)'::regprocedure,'public.post_thread_reply(text,text,text,text,text,bigint)'::regprocedure) AND a.grantee<>p.proowner LOOP
 grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
 EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
 END LOOP;
END $$;
GRANT SELECT ON public.thread_subscriptions TO app_user;
GRANT EXECUTE ON FUNCTION public.live_thread_root(text,text,text),public.readable_reply_notification(text),public.check_channel_nonce_scope(text,text),public.set_thread_subscription(text,text,boolean),public.post_thread_reply(text,text,text,text,text,bigint) TO app_user;
