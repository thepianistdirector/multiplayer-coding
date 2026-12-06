-- Saved occurrence offsets are UTF-16 code units; raw author text is never rewritten.
CREATE TABLE public.message_mentions (
 message_id text NOT NULL, project_id text NOT NULL, channel_id text NOT NULL,
 start_utf16 integer NOT NULL CHECK(start_utf16>=0), end_utf16 integer NOT NULL CHECK(end_utf16>start_utf16),
 user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE, username text NOT NULL,
 PRIMARY KEY(message_id,start_utf16),
 FOREIGN KEY(message_id,project_id,channel_id) REFERENCES public.messages(id,project_id,channel_id) ON DELETE CASCADE
);
ALTER TABLE public.message_mentions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_mentions FORCE ROW LEVEL SECURITY;
CREATE POLICY message_mentions_read ON public.message_mentions FOR SELECT USING (
 EXISTS(SELECT 1 FROM public.messages m WHERE m.id=message_id AND m.project_id=message_mentions.project_id AND m.channel_id=message_mentions.channel_id AND m.deleted_at IS NULL)
);
ALTER TABLE public.notifications ADD COLUMN mention_message_id text REFERENCES public.messages(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_mention_category CHECK(mention_message_id IS NULL OR (reply_message_id IS NULL AND category IS NOT DISTINCT FROM 'MENTION'));
CREATE UNIQUE INDEX notifications_message_recipient ON public.notifications((COALESCE(mention_message_id,reply_message_id)),user_id) WHERE mention_message_id IS NOT NULL OR reply_message_id IS NOT NULL;

CREATE FUNCTION public.message_mention_candidates(p_body text) RETURNS TABLE(start_utf16 integer,end_utf16 integer,username text)
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i integer:=1; n integer:=length(p_body); j integer; k integer; width integer; finish integer; line text; run text; matched text[]; token text[]; closed boolean;
 chars text[]:=regexp_split_to_array(p_body,''); offsets integer[]:=ARRAY[0]; offset_value integer:=0;
BEGIN
 -- Compute Unicode-to-UTF16 offsets once, not once per occurrence. Char-array
 -- indexing also avoids rescanning UTF-8 prefixes for each code delimiter.
 FOR j IN 1..n LOOP
  offset_value:=offset_value+CASE WHEN ascii(chars[j])>65535 THEN 2 ELSE 1 END;
  offsets[j+1]:=offset_value;
 END LOOP;
 WHILE i<=n LOOP
  IF i=1 OR chars[i-1]=E'\n' THEN
   finish:=i; WHILE finish<=n AND chars[finish]<>E'\n' LOOP finish:=finish+1; END LOOP;
   line:=array_to_string(chars[i:finish-1],'');
   matched:=regexp_match(line,'^( {0,3})(`{3,}|~{3,})');
   IF matched IS NOT NULL THEN
    run:=matched[2]; i:=finish+1;
    WHILE i<=n LOOP
     finish:=i; WHILE finish<=n AND chars[finish]<>E'\n' LOOP finish:=finish+1; END LOOP;
     line:=regexp_replace(array_to_string(chars[i:finish-1],''),E'\r$','');
     i:=finish+1;
     matched:=regexp_match(line,'^( {0,3})(`+|~+)[ \t]*$');
     EXIT WHEN matched IS NOT NULL AND substr(matched[2],1,1)=substr(run,1,1) AND length(matched[2])>=length(run);
    END LOOP;
    CONTINUE;
   END IF;
  END IF;
  IF chars[i]=chr(92) THEN i:=i+2; CONTINUE; END IF;
  IF chars[i]='`' THEN
   j:=i; WHILE chars[i]='`' LOOP i:=i+1; END LOOP;
   width:=i-j; j:=i; closed:=false;
   WHILE j<=n LOOP
    IF chars[j]<>'`' THEN j:=j+1; CONTINUE; END IF;
    k:=j; WHILE chars[j]='`' LOOP j:=j+1; END LOOP;
    IF j-k=width THEN i:=j; closed:=true; EXIT; END IF;
   END LOOP;
   IF closed THEN CONTINUE; END IF;
  END IF;
  IF chars[i]='@' AND (i=1 OR chars[i-1]!~'[[:alnum:]_@/.:+\-]') THEN
   token:=regexp_match(array_to_string(chars[i:LEAST(i+25,n)],''),'^@([a-z][a-z0-9_]{2,23})(?![a-z0-9_])','i');
   IF token IS NOT NULL AND (i+length(token[1])+1>n OR chars[i+length(token[1])+1]!~'[[:alnum:]_]') THEN
    start_utf16:=offsets[i]; end_utf16:=start_utf16+length(token[1])+1; username:=lower(token[1]); RETURN NEXT;
    i:=i+length(token[1])+1; CONTINUE;
   END IF;
  END IF;
  i:=i+1;
 END LOOP;
END $$;

-- Before arrival allocation, lock in the same project -> members -> org order as replies.
-- Only authored messages may derive mentions. Clients never supply trusted occurrence rows.
CREATE FUNCTION public.lock_message_mentions() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor text:=public.current_app_user();
BEGIN
 -- Plain messages need the same project-before-counter order as mention/reply
 -- writers. Acquire their existing FK KEY SHARE requirement early; leaving it
 -- until insertion can invert a concurrent writer's project -> counter locks.
 IF NOT EXISTS(SELECT 1 FROM public.message_mention_candidates(NEW.body)) THEN
  PERFORM 1 FROM public.projects WHERE id=NEW.project_id FOR KEY SHARE;
  RETURN NEW;
 END IF;
 PERFORM 1 FROM public.projects WHERE id=NEW.project_id FOR UPDATE;
 IF NOT FOUND OR NOT public.can_read_project_content(NEW.project_id) OR NOT EXISTS(SELECT 1 FROM public.channels WHERE id=NEW.channel_id AND project_id=NEW.project_id) THEN RAISE EXCEPTION 'Channel not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM public.project_members WHERE project_id=NEW.project_id ORDER BY user_id COLLATE "C" FOR SHARE;
 PERFORM 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id WHERE p.id=NEW.project_id AND m.user_id=actor FOR SHARE OF m;
 IF actor IS NULL OR NEW.author_user_id IS DISTINCT FROM actor OR NEW.author_type<>'HUMAN' OR NOT EXISTS(SELECT 1 FROM public.project_members WHERE project_id=NEW.project_id AND user_id=actor) OR NOT (
  EXISTS(SELECT 1 FROM public.project_members WHERE project_id=NEW.project_id AND user_id=actor AND role IN ('OWNER','ADMIN','MAINTAINER','REVIEWER','BUILDER','MEMBER')) OR
  EXISTS(SELECT 1 FROM public.org_members m JOIN public.projects p ON p.organization_id=m.organization_id WHERE p.id=NEW.project_id AND m.user_id=actor AND m.role IN ('ORG_OWNER','ORG_ADMIN','ORG_MEMBER'))
 ) THEN RAISE EXCEPTION 'Current author with channel.write required' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a_lock_message_mentions BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.lock_message_mentions();

CREATE FUNCTION public.save_message_mentions() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE slug text; target text;
BEGIN
 INSERT INTO public.message_mentions(message_id,project_id,channel_id,start_utf16,end_utf16,user_id,username)
 SELECT NEW.id,NEW.project_id,NEW.channel_id,c.start_utf16,c.end_utf16,u.id,u.username
 FROM public.message_mention_candidates(NEW.body) c JOIN public.users u ON lower(u.username)=c.username
 WHERE u.username_claimed_at IS NOT NULL;
 SELECT p.slug INTO slug FROM public.projects p WHERE p.id=NEW.project_id;
 target:='/p/'||public.thread_url_component(slug)||'/threads/'||public.thread_url_component(COALESCE(NEW.thread_root_id,NEW.id));
 IF NEW.thread_root_id IS NOT NULL THEN target:=target||'?reply='||public.thread_url_component(NEW.id)||'#message-'||public.thread_url_component(NEW.id); END IF;
 -- This AFTER INSERT runs before post_thread_reply's REPLY fan-out. Its existing
 -- ON CONFLICT DO NOTHING gives explicit mentions priority on the shared identity.
 INSERT INTO public.notifications(id,user_id,title,body,read,category,target_url,mention_message_id,created_at)
 SELECT 'ntf_'||replace(gen_random_uuid()::text,'-',''),m.user_id,'You were mentioned','Someone mentioned you in a conversation.',false,'MENTION',target,NEW.id,NEW.created_at
 FROM (SELECT DISTINCT user_id FROM public.message_mentions WHERE message_id=NEW.id) m
 JOIN public.project_members pm ON pm.project_id=NEW.project_id AND pm.user_id=m.user_id
 WHERE m.user_id<>NEW.author_user_id ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER save_message_mentions AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.save_message_mentions();

-- No edit feature is introduced. Direct body updates invalidate the old derived data
-- atomically, and never reinterpret newly typed handles or generate another event.
CREATE FUNCTION public.invalidate_message_mentions() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.body IS DISTINCT FROM OLD.body THEN
  DELETE FROM public.notifications WHERE mention_message_id=OLD.id;
  DELETE FROM public.message_mentions WHERE message_id=OLD.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invalidate_message_mentions BEFORE UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION public.invalidate_message_mentions();

CREATE FUNCTION public.readable_mention_notification(p_message text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.messages m JOIN public.project_members pm ON pm.project_id=m.project_id AND pm.user_id=public.current_app_user()
 JOIN public.message_mentions mm ON mm.message_id=m.id AND mm.user_id=pm.user_id
 WHERE m.id=p_message AND m.deleted_at IS NULL AND public.can_read_project_content(m.project_id) AND (m.thread_root_id IS NULL OR public.live_thread_root(m.thread_root_id,m.project_id,m.channel_id)))
$$;
CREATE POLICY notifications_live_mention ON public.notifications AS RESTRICTIVE FOR ALL TO PUBLIC
 USING(mention_message_id IS NULL OR public.readable_mention_notification(mention_message_id))
 WITH CHECK(mention_message_id IS NULL OR public.readable_mention_notification(mention_message_id));
CREATE FUNCTION public.guard_mention_notification() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' AND NEW.mention_message_id IS NOT NULL AND current_user<>pg_catalog.pg_get_userbyid((SELECT relowner FROM pg_catalog.pg_class WHERE oid='public.notifications'::regclass)) THEN
  RAISE EXCEPTION 'Use the message writer' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' AND (OLD.mention_message_id IS NOT NULL OR NEW.mention_message_id IS NOT NULL) AND
  (NEW.mention_message_id IS DISTINCT FROM OLD.mention_message_id OR NEW.reply_message_id IS DISTINCT FROM OLD.reply_message_id OR NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.category IS DISTINCT FROM OLD.category OR NEW.target_url IS DISTINCT FROM OLD.target_url OR NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body) THEN
  RAISE EXCEPTION 'Mention notification target is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_mention_notification BEFORE INSERT OR UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.guard_mention_notification();

DO $$
DECLARE target record; grantee_sql text;
BEGIN
 FOR target IN SELECT a.grantee FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a WHERE c.oid='public.message_mentions'::regclass AND a.grantee<>c.relowner LOOP
 grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
 EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.message_mentions FROM %s',grantee_sql);
 END LOOP;
 FOR target IN SELECT DISTINCT p.oid::regprocedure AS signature,a.grantee FROM pg_catalog.pg_proc p CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE p.oid IN ('public.message_mention_candidates(text)'::regprocedure,'public.lock_message_mentions()'::regprocedure,'public.save_message_mentions()'::regprocedure,'public.invalidate_message_mentions()'::regprocedure,'public.readable_mention_notification(text)'::regprocedure,'public.guard_mention_notification()'::regprocedure) AND a.grantee<>p.proowner LOOP
 grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
 EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
 END LOOP;
END $$;
GRANT SELECT ON public.message_mentions TO app_user;
GRANT EXECUTE ON FUNCTION public.readable_mention_notification(text) TO PUBLIC;
