-- Sparse state: existing messages have version zero and no chosen reactions.
ALTER TABLE public.messages ADD CONSTRAINT messages_reaction_scope_unique UNIQUE(id,project_id,channel_id);
CREATE TABLE public.message_reaction_versions (
 message_id text PRIMARY KEY,
 project_id text NOT NULL,
 channel_id text NOT NULL,
 version bigint NOT NULL CHECK(version>=0 AND version<=9007199254740991),
 FOREIGN KEY(message_id,project_id,channel_id) REFERENCES public.messages(id,project_id,channel_id) ON DELETE CASCADE
);
CREATE TABLE public.message_reactions (
 message_id text NOT NULL,
 project_id text NOT NULL,
 channel_id text NOT NULL,
 user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 reaction_key text NOT NULL CHECK(reaction_key IN ('like','heart','celebrate','rocket','eyes','idea')),
 PRIMARY KEY(message_id,user_id,reaction_key),
 FOREIGN KEY(message_id,project_id,channel_id) REFERENCES public.messages(id,project_id,channel_id) ON DELETE CASCADE
);
ALTER TABLE public.message_reaction_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reaction_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY message_reaction_versions_read ON public.message_reaction_versions FOR SELECT TO app_user
 USING(public.can_read_project_content(project_id) AND EXISTS(SELECT 1 FROM public.messages m WHERE m.id=message_id AND m.project_id=message_reaction_versions.project_id AND m.channel_id=message_reaction_versions.channel_id AND m.deleted_at IS NULL));
CREATE POLICY message_reactions_read ON public.message_reactions FOR SELECT TO app_user
 USING(public.can_read_project_content(project_id) AND EXISTS(SELECT 1 FROM public.messages m WHERE m.id=message_id AND m.project_id=message_reactions.project_id AND m.channel_id=message_reactions.channel_id AND m.deleted_at IS NULL));

-- Count changes from user deletion cascades also advance existing versions.
CREATE FUNCTION public.message_reaction_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO public.message_reaction_versions(message_id,project_id,channel_id,version)
  VALUES(NEW.message_id,NEW.project_id,NEW.channel_id,1)
  ON CONFLICT(message_id) DO UPDATE SET version=message_reaction_versions.version+1;
 ELSE
  UPDATE public.message_reaction_versions SET version=version+1 WHERE message_id=OLD.message_id;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER message_reaction_changed AFTER INSERT OR DELETE ON public.message_reactions
 FOR EACH ROW EXECUTE FUNCTION public.message_reaction_changed();

CREATE FUNCTION public.set_message_reaction(p_project text,p_channel text,p_message text,p_key text,p_active boolean) RETURNS void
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
 PERFORM 1 FROM public.messages m WHERE m.id=p_message AND m.project_id=p_project AND m.channel_id=p_channel AND m.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE='P0002'; END IF;
 IF p_active THEN
  INSERT INTO public.message_reactions(message_id,project_id,channel_id,user_id,reaction_key)
  VALUES(p_message,p_project,p_channel,v_actor,p_key) ON CONFLICT DO NOTHING;
 ELSE
  DELETE FROM public.message_reactions WHERE message_id=p_message AND user_id=v_actor AND reaction_key=p_key;
 END IF;
END $$;

-- Revoke every inherited ACL on these new objects, including hosted API roles.
DO $$
DECLARE target record; grantee_sql text;
BEGIN
 FOR target IN
  SELECT DISTINCT c.relname,a.grantee FROM pg_catalog.pg_class c
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
  WHERE c.oid IN ('public.message_reactions'::regclass,'public.message_reaction_versions'::regclass) AND a.grantee<>c.relowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s',target.relname,grantee_sql);
 END LOOP;
 FOR target IN
  SELECT DISTINCT p.oid::regprocedure AS signature,a.grantee FROM pg_catalog.pg_proc p
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
  WHERE p.oid IN ('public.set_message_reaction(text,text,text,text,boolean)'::regprocedure,'public.message_reaction_changed()'::regprocedure) AND a.grantee<>p.proowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
 END LOOP;
END $$;
GRANT SELECT ON public.message_reactions,public.message_reaction_versions TO app_user;
GRANT EXECUTE ON FUNCTION public.set_message_reaction(text,text,text,text,boolean) TO app_user;
