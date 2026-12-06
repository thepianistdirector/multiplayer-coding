-- Coordination records only; no task/execution/publication authority is changed.
CREATE TABLE task_questions (
 id text PRIMARY KEY, project_id text NOT NULL REFERENCES projects(id),
 task_id text NOT NULL REFERENCES tasks(id), channel_id text NOT NULL REFERENCES channels(id),
 task_revision_id text NOT NULL, created_by text NOT NULL REFERENCES users(id),
 created_at bigint NOT NULL, input jsonb NOT NULL
);
CREATE UNIQUE INDEX task_question_nonce ON task_questions(project_id,created_by,(input->>'nonce'));
CREATE TABLE task_question_decisions (
 id text PRIMARY KEY, question_id text NOT NULL REFERENCES task_questions(id),
 project_id text NOT NULL REFERENCES projects(id), sequence integer NOT NULL CHECK(sequence>0),
 recorded_by text NOT NULL REFERENCES users(id), recorded_at bigint NOT NULL,
 disposition text NOT NULL CHECK(disposition IN ('WAIT','CONTINUE','STOP')),
 answer text NOT NULL CHECK(length(answer) BETWEEN 1 AND 4000), input jsonb NOT NULL,
 citation jsonb, UNIQUE(question_id,sequence)
);
CREATE UNIQUE INDEX task_question_decision_nonce ON task_question_decisions(question_id,recorded_by,(input->>'nonce'));
CREATE INDEX task_questions_page ON task_questions(project_id,task_id,created_at,id);

CREATE FUNCTION task_question_scope(p_project text,p_task text,p_channel text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT public.can_read_project_content(p_project)
 AND EXISTS(SELECT 1 FROM public.channels WHERE id=p_channel AND project_id=p_project)
 AND EXISTS(SELECT 1 FROM public.tasks t WHERE t.id=p_task AND t.project_id=p_project
  AND (public.can_manage_task_publication(p_project) OR EXISTS(SELECT 1 FROM public.task_publication_entries e WHERE e.task_id=t.id AND e.state IN ('LEGACY_UNREVIEWED','PUBLISHED'))))
$$;
REVOKE ALL ON FUNCTION task_question_scope(text,text,text) FROM PUBLIC;
ALTER TABLE task_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_questions FORCE ROW LEVEL SECURITY;
ALTER TABLE task_question_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_question_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY task_questions_read ON task_questions FOR SELECT TO app_user USING(task_question_scope(project_id,task_id,channel_id));
CREATE POLICY task_question_decisions_read ON task_question_decisions FOR SELECT TO app_user USING(EXISTS(SELECT 1 FROM task_questions q WHERE q.id=question_id));
REVOKE ALL ON task_questions,task_question_decisions FROM PUBLIC;
-- Citation and replay payload remain behind the scoped projection below.

CREATE FUNCTION task_question_citation(p_decision text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT d.citation FROM public.task_question_decisions d JOIN public.task_questions q ON q.id=d.question_id
 WHERE d.id=p_decision AND public.task_question_scope(q.project_id,q.task_id,q.channel_id)
 AND EXISTS(SELECT 1 FROM public.proposals p WHERE p.id=d.citation->>'proposalId' AND p.project_id=q.project_id
  AND (public.can_manage_task_publication(q.project_id) OR NOT EXISTS(SELECT 1 FROM public.task_publication_entries e WHERE e.proposal_id=p.id AND NOT e.poll_visible)))
$$;
REVOKE ALL ON FUNCTION task_question_citation(text) FROM PUBLIC;

-- Lock the actor's current membership rows before testing the existing role sets.
CREATE FUNCTION task_question_authority(p_project text,p_decide boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor text:=public.current_app_user();
BEGIN
 IF v_actor IS NULL THEN RAISE EXCEPTION 'sign in required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.project_members WHERE project_id=p_project AND user_id=v_actor FOR SHARE;
 PERFORM 1 FROM public.org_members om JOIN public.projects p ON p.organization_id=om.organization_id WHERE p.id=p_project AND om.user_id=v_actor FOR SHARE OF om;
 IF NOT (EXISTS(SELECT 1 FROM public.project_members WHERE project_id=p_project AND user_id=v_actor AND
  (role IN ('OWNER','ADMIN','MAINTAINER') OR (NOT p_decide AND role IN ('REVIEWER','BUILDER','MEMBER'))))
 OR EXISTS(SELECT 1 FROM public.org_members om JOIN public.projects p ON p.organization_id=om.organization_id WHERE p.id=p_project AND om.user_id=v_actor AND
  (om.role IN ('ORG_OWNER','ORG_ADMIN') OR (NOT p_decide AND om.role='ORG_MEMBER')))) THEN
  RAISE EXCEPTION 'missing capability' USING ERRCODE='42501';
 END IF;
END $$;
REVOKE ALL ON FUNCTION task_question_authority(text,boolean) FROM PUBLIC;
-- Internal helper; no direct app execution grant needed.

CREATE FUNCTION create_task_question_guarded(p_slug text,p_id text,p_input jsonb) RETURNS SETOF task_questions
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_project text; v_task public.tasks%ROWTYPE; v_old public.task_questions%ROWTYPE; v_actor text:=public.current_app_user(); v_key text; v_url text;
BEGIN
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_input-ARRAY['taskId','expectedTaskRevision','channelId','question','blockedWork','contextUrl','nonce']<>'{}'::jsonb
 OR NOT p_input ?& ARRAY['taskId','expectedTaskRevision','channelId','question','blockedWork','contextUrl','nonce'] THEN RAISE EXCEPTION 'invalid question' USING ERRCODE='22023'; END IF;
 FOREACH v_key IN ARRAY ARRAY['taskId','channelId','question','blockedWork','nonce'] LOOP
  IF jsonb_typeof(p_input->v_key) IS DISTINCT FROM 'string' OR (p_input->>v_key)~'^[[:space:]]*$' OR length(p_input->>v_key)>(CASE v_key WHEN 'question' THEN 4000 WHEN 'blockedWork' THEN 2000 ELSE 300 END) THEN RAISE EXCEPTION 'invalid question text' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF jsonb_typeof(p_input->'expectedTaskRevision') IS DISTINCT FROM 'number' OR (p_input->>'expectedTaskRevision')!~'^[1-9][0-9]*$' THEN RAISE EXCEPTION 'invalid revision' USING ERRCODE='22023'; END IF;
 IF p_input->'contextUrl'<>'null'::jsonb THEN
  v_url:=p_input->>'contextUrl'; IF jsonb_typeof(p_input->'contextUrl') IS DISTINCT FROM 'string' OR length(v_url)>2048 OR v_url~'[[:space:][:cntrl:]\\]' OR v_url!~*'^https?://[^/@?#]+([/?#]|$)' THEN RAISE EXCEPTION 'invalid URL' USING ERRCODE='22023'; END IF;
 END IF;
 SELECT id INTO v_project FROM public.projects WHERE slug=p_slug;
 IF v_project IS NULL OR NOT public.task_question_scope(v_project,p_input->>'taskId',p_input->>'channelId') THEN RAISE EXCEPTION 'question not found' USING ERRCODE='P0002'; END IF;
 PERFORM public.task_question_authority(v_project,false);
 -- Serialize one actor/project's create nonce admission without changing message nonce scope.
 PERFORM pg_advisory_xact_lock(hashtextextended('task-question/'||v_project||'/'||v_actor,0));
 SELECT * INTO v_old FROM public.task_questions WHERE project_id=v_project AND created_by=v_actor AND input->>'nonce'=p_input->>'nonce';
 IF FOUND THEN IF v_old.input IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'question nonce already used' USING ERRCODE='40001'; END IF; RETURN NEXT v_old; RETURN; END IF;
 SELECT * INTO v_task FROM public.tasks WHERE id=p_input->>'taskId' AND project_id=v_project FOR SHARE;
 IF v_task.revision::text<>p_input->>'expectedTaskRevision' THEN RAISE EXCEPTION 'task revision changed' USING ERRCODE='40001'; END IF;
 INSERT INTO public.task_questions VALUES(p_id,v_project,v_task.id,p_input->>'channelId',v_task.revision_id,v_actor,(extract(epoch FROM clock_timestamp())*1000)::bigint,p_input) RETURNING * INTO v_old;
 RETURN NEXT v_old;
END $$;
REVOKE ALL ON FUNCTION create_task_question_guarded(text,text,jsonb) FROM PUBLIC;

CREATE FUNCTION record_task_question_decision_guarded(p_slug text,p_question text,p_id text,p_input jsonb) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE q public.task_questions%ROWTYPE; d public.task_question_decisions%ROWTYPE; p public.proposals%ROWTYPE; v_actor text:=public.current_app_user(); v_sequence integer; v_citation jsonb:=NULL; v_key text;
BEGIN
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR p_input-ARRAY['expectedDecisionRevision','disposition','answer','citedProposalId','nonce']<>'{}'::jsonb
 OR NOT p_input ?& ARRAY['expectedDecisionRevision','disposition','answer','citedProposalId','nonce'] THEN RAISE EXCEPTION 'invalid decision' USING ERRCODE='22023'; END IF;
 FOREACH v_key IN ARRAY ARRAY['answer','nonce','disposition'] LOOP
  IF jsonb_typeof(p_input->v_key) IS DISTINCT FROM 'string' OR (p_input->>v_key)~'^[[:space:]]*$' OR length(p_input->>v_key)>(CASE v_key WHEN 'answer' THEN 4000 ELSE 300 END) THEN RAISE EXCEPTION 'invalid decision text' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF p_input->>'disposition' NOT IN ('WAIT','CONTINUE','STOP') OR jsonb_typeof(p_input->'expectedDecisionRevision') IS DISTINCT FROM 'number' OR (p_input->>'expectedDecisionRevision')!~'^(0|[1-9][0-9]*)$' THEN RAISE EXCEPTION 'invalid decision' USING ERRCODE='22023'; END IF;
 IF p_input->'citedProposalId'<>'null'::jsonb AND (jsonb_typeof(p_input->'citedProposalId') IS DISTINCT FROM 'string' OR length(p_input->>'citedProposalId') NOT BETWEEN 1 AND 300) THEN RAISE EXCEPTION 'invalid citation' USING ERRCODE='22023'; END IF;
 SELECT x.* INTO q FROM public.task_questions x JOIN public.projects pr ON pr.id=x.project_id WHERE x.id=p_question AND pr.slug=p_slug FOR UPDATE OF x;
 IF NOT FOUND OR NOT public.task_question_scope(q.project_id,q.task_id,q.channel_id) THEN RAISE EXCEPTION 'question not found' USING ERRCODE='P0002'; END IF;
 PERFORM public.task_question_authority(q.project_id,true);
 SELECT * INTO d FROM public.task_question_decisions WHERE question_id=q.id AND recorded_by=v_actor AND input->>'nonce'=p_input->>'nonce';
 IF FOUND THEN IF d.input IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'decision nonce already used' USING ERRCODE='40001'; END IF; RETURN d.id; END IF;
 SELECT COALESCE(max(sequence),0) INTO v_sequence FROM public.task_question_decisions WHERE question_id=q.id;
 IF v_sequence::text<>p_input->>'expectedDecisionRevision' THEN RAISE EXCEPTION 'decision revision changed' USING ERRCODE='40001'; END IF;
 IF p_input->'citedProposalId'<>'null'::jsonb THEN
  SELECT * INTO p FROM public.proposals WHERE id=p_input->>'citedProposalId' AND project_id=q.project_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'poll not found' USING ERRCODE='P0002'; END IF;
  IF p.status NOT IN ('DECIDED_APPROVED','DECIDED_REJECTED') THEN RAISE EXCEPTION 'cite a decided poll' USING ERRCODE='P0001'; END IF;
  v_citation:=jsonb_build_object('proposalId',p.id,'revision',p.revision,'status',p.status,'approvedOptionKey',p.approved_option_key);
 END IF;
 INSERT INTO public.task_question_decisions VALUES(p_id,q.id,q.project_id,v_sequence+1,v_actor,(extract(epoch FROM clock_timestamp())*1000)::bigint,p_input->>'disposition',p_input->>'answer',p_input,v_citation);
 RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION record_task_question_decision_guarded(text,text,text,jsonb) FROM PUBLIC;

-- Deployment default ACLs can grant explicit API-role privileges; revoking PUBLIC
-- alone does not remove those grants. Reset only this migration's new objects,
-- preserving each object's owner and leaving role/default/unrelated ACLs untouched.
DO $$
DECLARE target record; grantee_sql text;
BEGIN
 FOR target IN
  SELECT DISTINCT c.relname, a.grantee
  FROM pg_catalog.pg_class c
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
  WHERE c.oid IN ('public.task_questions'::regclass,'public.task_question_decisions'::regclass)
   AND a.grantee<>c.relowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %s',target.relname,grantee_sql);
 END LOOP;
 FOR target IN
  SELECT DISTINCT p.oid::regprocedure AS signature, a.grantee
  FROM pg_catalog.pg_proc p
  CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
  WHERE p.oid IN (
   'public.task_question_scope(text,text,text)'::regprocedure,
   'public.task_question_citation(text)'::regprocedure,
   'public.task_question_authority(text,boolean)'::regprocedure,
   'public.create_task_question_guarded(text,text,jsonb)'::regprocedure,
   'public.record_task_question_decision_guarded(text,text,text,jsonb)'::regprocedure)
   AND a.grantee<>p.proowner
 LOOP
  grantee_sql:=CASE WHEN target.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(target.grantee)) END;
  EXECUTE pg_catalog.format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %s',target.signature,grantee_sql);
 END LOOP;
END $$;

-- The app reads scoped questions and safe decision columns; all writes use guards.
-- task_question_authority remains owner-only, called internally by the guards.
GRANT EXECUTE ON FUNCTION task_question_scope(text,text,text) TO app_user;
GRANT SELECT ON task_questions TO app_user;
GRANT SELECT(id,question_id,project_id,sequence,recorded_by,recorded_at,disposition,answer) ON task_question_decisions TO app_user;
GRANT EXECUTE ON FUNCTION task_question_citation(text) TO app_user;
GRANT EXECUTE ON FUNCTION create_task_question_guarded(text,text,jsonb) TO app_user;
GRANT EXECUTE ON FUNCTION record_task_question_decision_guarded(text,text,text,jsonb) TO app_user;
