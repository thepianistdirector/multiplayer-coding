-- Arrival order is internal coordination metadata, not a replacement for authored
-- timestamps. The migration is run transactionally by the repository migrator.
-- Freeze every existing admission/message path during backfill and hook install.
LOCK TABLE public.projects, public.channels, public.messages, public.project_members IN ACCESS EXCLUSIVE MODE;

CREATE TABLE public.project_message_counters (
  project_id text PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  last_position bigint NOT NULL CHECK (last_position BETWEEN 0 AND 9007199254740991)
);
ALTER TABLE public.messages ADD COLUMN arrival_position bigint;
ALTER TABLE public.project_members ADD COLUMN message_join_position bigint;
WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY project_id ORDER BY created_at, id COLLATE "C") AS position
  FROM public.messages
)
UPDATE public.messages m SET arrival_position=n.position FROM numbered n WHERE n.id=m.id;
INSERT INTO public.project_message_counters(project_id,last_position)
SELECT p.id, COALESCE(max(m.arrival_position),0) FROM public.projects p
LEFT JOIN public.messages m ON m.project_id=p.id GROUP BY p.id;
-- Owner-approved rollout: existing members begin with zero unread. This does not
-- assert a historical reading event or reconstruct past transaction commit order.
UPDATE public.project_members pm SET message_join_position=c.last_position
FROM public.project_message_counters c WHERE c.project_id=pm.project_id;
ALTER TABLE public.messages ALTER COLUMN arrival_position SET NOT NULL;
ALTER TABLE public.messages ADD CONSTRAINT messages_arrival_position_check CHECK(arrival_position BETWEEN 1 AND 9007199254740991);
ALTER TABLE public.project_members ALTER COLUMN message_join_position SET NOT NULL;
ALTER TABLE public.project_members ADD CONSTRAINT project_members_join_position_check CHECK(message_join_position BETWEEN 0 AND 9007199254740991);
CREATE UNIQUE INDEX messages_project_arrival_unique ON public.messages(project_id,arrival_position);
CREATE INDEX messages_history_page ON public.messages(project_id,channel_id,created_at,id COLLATE "C") WHERE deleted_at IS NULL;
CREATE INDEX messages_channel_arrival ON public.messages(project_id,channel_id,arrival_position) WHERE deleted_at IS NULL;
ALTER TABLE public.channels ADD CONSTRAINT channels_id_project_unique UNIQUE(id,project_id);

CREATE TABLE public.channel_read_states (
  project_id text NOT NULL,
  user_id text NOT NULL,
  channel_id text NOT NULL,
  read_through bigint NOT NULL CHECK(read_through BETWEEN 0 AND 9007199254740991),
  updated_at bigint NOT NULL,
  PRIMARY KEY(user_id,channel_id),
  FOREIGN KEY(project_id,user_id) REFERENCES public.project_members(project_id,user_id) ON DELETE CASCADE,
  FOREIGN KEY(channel_id,project_id) REFERENCES public.channels(id,project_id) ON DELETE CASCADE
);
CREATE INDEX channel_read_states_project_user ON public.channel_read_states(project_id,user_id);

-- A dedicated counter row serializes joins with message arrivals without taking
-- a projects-row lock after existing admission functions' FOR SHARE locks.
CREATE FUNCTION public.channel_history_message_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.channels c WHERE c.id=NEW.channel_id AND c.project_id=NEW.project_id) THEN
    RAISE EXCEPTION 'Channel not found' USING ERRCODE='23503';
  END IF;
  INSERT INTO public.project_message_counters(project_id,last_position) VALUES(NEW.project_id,0)
  ON CONFLICT(project_id) DO NOTHING;
  UPDATE public.project_message_counters SET last_position=last_position+1
  WHERE project_id=NEW.project_id RETURNING last_position INTO NEW.arrival_position;
  RETURN NEW;
END $$;
CREATE FUNCTION public.channel_history_member_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  INSERT INTO public.project_message_counters(project_id,last_position) VALUES(NEW.project_id,0)
  ON CONFLICT(project_id) DO NOTHING;
  SELECT last_position INTO NEW.message_join_position FROM public.project_message_counters
  WHERE project_id=NEW.project_id FOR UPDATE;
  RETURN NEW;
END $$;
CREATE FUNCTION public.channel_history_message_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.arrival_position IS DISTINCT FROM OLD.arrival_position OR NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'Message arrival position is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION public.channel_history_member_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.message_join_position IS DISTINCT FROM OLD.message_join_position
     OR NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Membership read baseline is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER channel_history_message_insert BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.channel_history_message_insert();
CREATE TRIGGER channel_history_member_insert BEFORE INSERT ON public.project_members FOR EACH ROW EXECUTE FUNCTION public.channel_history_member_insert();
CREATE TRIGGER channel_history_message_immutable BEFORE UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION public.channel_history_message_immutable();
CREATE TRIGGER channel_history_member_immutable BEFORE UPDATE ON public.project_members FOR EACH ROW EXECUTE FUNCTION public.channel_history_member_immutable();

ALTER TABLE public.project_message_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_message_counters FORCE ROW LEVEL SECURITY;
ALTER TABLE public.channel_read_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_read_states FORCE ROW LEVEL SECURITY;
CREATE POLICY project_message_counters_read ON public.project_message_counters FOR SELECT TO app_user
USING(public.can_read_project_content(project_id));
CREATE POLICY channel_read_states_read ON public.channel_read_states FOR SELECT TO app_user
USING(user_id=public.current_app_user() AND public.can_read_project_content(project_id)
 AND EXISTS(SELECT 1 FROM public.channels c WHERE c.id=channel_read_states.channel_id AND c.project_id=channel_read_states.project_id));

-- Only this guarded native mutation may write read state. Callers send a real
-- message ID, never an arbitrary watermark. Hold membership until commit so
-- deletion/rejoin cannot revive an earlier membership's acknowledgement.
CREATE FUNCTION public.advance_channel_read(p_project text,p_channel text,p_message text) RETURNS void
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
  WHERE id=p_message AND project_id=p_project AND channel_id=p_channel AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE='P0002'; END IF;
  IF v_position<=v_baseline THEN RETURN; END IF;
  INSERT INTO public.channel_read_states(project_id,user_id,channel_id,read_through,updated_at)
  VALUES(p_project,v_actor,p_channel,v_position,(extract(epoch FROM clock_timestamp())*1000)::bigint)
  ON CONFLICT(user_id,channel_id) DO UPDATE SET read_through=EXCLUDED.read_through,updated_at=EXCLUDED.updated_at
  WHERE channel_read_states.read_through<EXCLUDED.read_through;
END $$;

-- Strip only new objects' inherited/default grants, including explicit Supabase
-- API-role grants. Allocators are trigger-only and read state is not a Data API.
DO $$
DECLARE target record; grantee_sql text;
BEGIN
 FOR target IN
  SELECT DISTINCT c.relname,a.grantee FROM pg_catalog.pg_class c
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
  WHERE c.oid IN ('public.project_message_counters'::regclass,'public.channel_read_states'::regclass) AND a.grantee<>c.relowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s',target.relname,grantee_sql);
 END LOOP;
 FOR target IN
  SELECT DISTINCT p.oid::regprocedure AS signature,a.grantee FROM pg_catalog.pg_proc p
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
  WHERE p.oid IN ('public.channel_history_message_insert()'::regprocedure,'public.channel_history_member_insert()'::regprocedure,
   'public.channel_history_message_immutable()'::regprocedure,'public.channel_history_member_immutable()'::regprocedure,
   'public.advance_channel_read(text,text,text)'::regprocedure) AND a.grantee<>p.proowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
 END LOOP;
END $$;
GRANT SELECT ON public.project_message_counters,public.channel_read_states TO app_user;
GRANT EXECUTE ON FUNCTION public.advance_channel_read(text,text,text) TO app_user;
