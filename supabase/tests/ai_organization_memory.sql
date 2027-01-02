-- WerkFlow KI's organization memory (migration 20271211170000, werk-flow/werkflow-planning#539,
-- B6 of #20): only Admin and Büro of the organization propose, review, write and read it; an
-- employee, a foreign organization's member and a suspended Büro member are refused; a proposal
-- waits, ten at most per document, and a repeat of its call proposes nothing new; a take-over
-- writes exactly its line as a version naming the proposal, a rejection changes nothing, and
-- both end it, and a repeat of its call queues nothing again; an expired or decided proposal cannot
-- be decided, nor taken over once the line it replaces is gone or while WerkFlow KI is off; a
-- reviewer reads only waiting proposals, never the proposer's thread or call; access counts at the
-- time after the locks; a document stays under the
-- 2,000 bytes a turn loads; Aufgaben reads the waiting proposals. Runs in one transaction and rolls back.
begin;

do $$
declare
  api_role text;
  fn text;
begin
  foreach fn in array array[
    'public.propose_organization_memory(uuid, uuid, uuid, text, public.ai_memory_document, jsonb)',
    'public.decide_organization_memory_proposal(uuid, uuid, uuid, boolean)',
    'public.save_organization_memory(uuid, uuid, public.ai_memory_document, integer, text, integer)'
  ] loop
    foreach api_role in array array['anon', 'authenticated'] loop
      if has_function_privilege(api_role, fn, 'execute') then
        raise exception 'A client role may call %: %', fn, api_role;
      end if;
    end loop;
    if not has_function_privilege('service_role', fn, 'execute') then
      raise exception 'service_role lost execute on %', fn;
    end if;
  end loop;
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(api_role, 'public.ai_memory_proposals', 'INSERT,UPDATE,DELETE,TRUNCATE') then
      raise exception 'A role may write ai_memory_proposals directly: %', api_role;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.ai_memory_proposals', 'SELECT') then
    raise exception 'anon may read ai_memory_proposals';
  end if;
  if not exists (select 1 from cron.job where jobname = 'werkflow-ai-memory-proposal-expiry') then
    raise exception 'The daily proposal expiry job is not scheduled';
  end if;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('ae710000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'org-memory-' || n || '@example.test', '', now(), '{}',
  json_build_object('first_name', 'Wissen', 'last_name', n::text), now(), now()
from generate_series(1, 5) n;
-- 1 is A's Admin, 2 A's Büro, 3 B's Admin, 4 A's employee, 5 a Büro member of A whom A suspends.
insert into public.organizations (id, name, admin_id, unique_code) values
('ae710000-0000-4000-8000-000000000010', 'Wissen SQL', 'ae710000-0000-4000-8000-000000000001', 'AIORG1'),
('ae710000-0000-4000-8000-000000000011', 'Wissen Fremd', 'ae710000-0000-4000-8000-000000000003', 'AIORG2');
insert into public.organization_members (organization_id, user_id, role) values
('ae710000-0000-4000-8000-000000000010', 'ae710000-0000-4000-8000-000000000002', 'buero'),
('ae710000-0000-4000-8000-000000000010', 'ae710000-0000-4000-8000-000000000004', 'employee'),
('ae710000-0000-4000-8000-000000000010', 'ae710000-0000-4000-8000-000000000005', 'buero');
select public.set_ai_organization_enabled('ae710000-0000-4000-8000-000000000010',
  'ae710000-0000-4000-8000-000000000001', true);
select public.set_ai_organization_enabled('ae710000-0000-4000-8000-000000000011',
  'ae710000-0000-4000-8000-000000000003', true);

-- A call's refusal, or null when it ran.
create function pg_temp.refusal(p_call text) returns text language plpgsql as $$
begin
  execute p_call;
  return null;
exception when raise_exception then
  return sqlerrm;
end;
$$;
-- A proposal of `p_user` for A's rules adding `p_line`, under call key `p_key`.
create function pg_temp.propose(p_user text, p_key text, p_line text) returns text language sql as $$
  select pg_temp.refusal(format(
    'select public.propose_organization_memory(%L, %L, %L, %L, %L, %L)',
    'ae710000-0000-4000-8000-000000000010', p_user, 'ae710000-0000-4000-8000-000000000020', p_key, 'regeln',
    json_build_object('aktion', 'hinzufuegen', 'neu', p_line)));
$$;
-- A's proposal from the fixture thread under call key `p_key`, as (organization, thread, call) is
-- unique: another organization's or thread's proposal with the same key never stands in for it.
create function pg_temp.proposal(p_key text) returns uuid language sql as $$
  select id from public.ai_memory_proposals
  where organization_id = 'ae710000-0000-4000-8000-000000000010'
    and thread_id = 'ae710000-0000-4000-8000-000000000020' and call_key = p_key;
$$;
-- A review of `p_user` in `p_org`.
create function pg_temp.decide(p_org text, p_user text, p_proposal uuid, p_approve boolean) returns text
language sql as $$
  select pg_temp.refusal(format('select public.decide_organization_memory_proposal(%L, %L, %L, %L)',
    p_org, p_user, p_proposal, p_approve));
$$;
-- What a person reads of A's and B's organization memory, as `documents | versions | proposals`.
create function pg_temp.visible(p_user uuid) returns text language plpgsql as $$
declare
  visible text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select concat_ws(' | ',
    (select count(*) from public.ai_memories where document <> 'person'),
    (select count(*) from public.ai_memory_versions mv join public.ai_memories m on m.id = mv.memory_id
      where m.document <> 'person'),
    (select count(*) from public.ai_memory_proposals)
  ) into visible;
  execute 'reset role';
  return visible;
end;
$$;
-- Whether `p_user` reads a proposer's thread and call: never, as no reader needs them.
create function pg_temp.reads_proposer_call(p_user uuid) returns boolean language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform proposal.thread_id, proposal.call_key from public.ai_memory_proposals proposal;
  execute 'reset role';
  return true;
exception when insufficient_privilege then
  -- The failed read's subtransaction takes the role back with it.
  return false;
end;
$$;
grant execute on function pg_temp.refusal(text), pg_temp.propose(text, text, text),
  pg_temp.proposal(text), pg_temp.decide(text, text, uuid, boolean), pg_temp.visible(uuid) to service_role;

-- Only Admin and Büro of the organization propose; a repeat of the call proposes nothing new; ten wait at most.
set local role service_role;
do $$
declare
  v_refusal text;
begin
  v_refusal := pg_temp.propose('ae710000-0000-4000-8000-000000000004', 'call-employee', 'Vom Monteur');
  if v_refusal is distinct from 'not_authorized' then
    raise exception 'An employee''s proposal was not refused (B6): %', v_refusal;
  end if;
  v_refusal := pg_temp.propose('ae710000-0000-4000-8000-000000000003', 'call-foreign', 'Von fremd');
  if v_refusal is distinct from 'ai_actor_without_access' then
    raise exception 'A foreign organization''s Admin proposed in the organization: %', v_refusal;
  end if;
  if pg_temp.propose('ae710000-0000-4000-8000-000000000002', 'call-1', 'Regel 1') is not null
    or pg_temp.propose('ae710000-0000-4000-8000-000000000002', 'call-1', 'Regel 1') is not null then
    raise exception 'Büro could not propose a rule';
  end if;
  if (select count(*) from public.ai_memory_proposals
      where organization_id = 'ae710000-0000-4000-8000-000000000010') is distinct from 1 then
    raise exception 'A repeat of the call proposed again, or an employee''s proposal was queued';
  end if;
  for n in 2..10 loop
    if pg_temp.propose('ae710000-0000-4000-8000-000000000001', 'call-' || n, 'Regel ' || n) is not null then
      raise exception 'Proposal % was refused', n;
    end if;
  end loop;
  v_refusal := pg_temp.propose('ae710000-0000-4000-8000-000000000001', 'call-11', 'Regel 11');
  if v_refusal is distinct from 'ai_memory_proposals_full' then
    raise exception 'An eleventh waiting proposal was not refused: %', v_refusal;
  end if;
end;
$$;
reset role;
select public.set_ai_organization_enabled('ae710000-0000-4000-8000-000000000010',
  'ae710000-0000-4000-8000-000000000001', false);
set local role service_role;
do $$
begin
  if pg_temp.propose('ae710000-0000-4000-8000-000000000002', 'call-off', 'Aus') is distinct from 'ai_disabled' then
    raise exception 'A proposal was taken while WerkFlow KI is switched off';
  end if;
  if pg_temp.decide('ae710000-0000-4000-8000-000000000010', 'ae710000-0000-4000-8000-000000000001',
      pg_temp.proposal('call-1'), true) is distinct from 'ai_disabled' then
    raise exception 'A proposal was taken over while WerkFlow KI is switched off';
  end if;
end;
$$;
reset role;
select public.set_ai_organization_enabled('ae710000-0000-4000-8000-000000000010',
  'ae710000-0000-4000-8000-000000000001', true);

-- Admin and Büro read the queue and the documents; an employee and a foreign Admin read none.
do $$
begin
  if pg_temp.visible('ae710000-0000-4000-8000-000000000002') is distinct from '1 | 0 | 10'
    or pg_temp.visible('ae710000-0000-4000-8000-000000000001') is distinct from '1 | 0 | 10' then
    raise exception 'Admin or Büro do not read the organization memory: %',
      pg_temp.visible('ae710000-0000-4000-8000-000000000002');
  end if;
  if pg_temp.visible('ae710000-0000-4000-8000-000000000004') is distinct from '0 | 0 | 0'
    or pg_temp.visible('ae710000-0000-4000-8000-000000000003') is distinct from '0 | 0 | 0' then
    raise exception 'An employee or a foreign organization reads the organization memory';
  end if;
  if pg_temp.reads_proposer_call('ae710000-0000-4000-8000-000000000001') then
    raise exception 'A reviewer reads the proposer''s thread and call';
  end if;
end;
$$;

-- A take-over writes its line once as a version naming the proposal; a rejection changes nothing;
-- both end the proposal. An employee, a foreign Admin and a foreign id decide nothing; an expired
-- proposal cannot be taken over.
update public.ai_memory_proposals set expires_at = now() - interval '1 minute'
where id = pg_temp.proposal('call-3');
set local role service_role;
do $$
declare
  v_org constant text := 'ae710000-0000-4000-8000-000000000010';
  v_first uuid := pg_temp.proposal('call-1');
  v_second uuid := pg_temp.proposal('call-2');
  v_stale uuid;
  v_refusal text;
begin
  v_refusal := pg_temp.decide(v_org, 'ae710000-0000-4000-8000-000000000004', v_first, true);
  if v_refusal is distinct from 'not_authorized' then
    raise exception 'An employee took a proposal over: %', v_refusal;
  end if;
  v_refusal := pg_temp.decide(v_org, 'ae710000-0000-4000-8000-000000000003', v_first, true);
  if v_refusal is distinct from 'ai_actor_without_access' then
    raise exception 'A foreign Admin took a proposal over: %', v_refusal;
  end if;
  v_refusal := pg_temp.decide('ae710000-0000-4000-8000-000000000011', 'ae710000-0000-4000-8000-000000000003',
    v_first, true);
  if v_refusal is distinct from 'ai_memory_proposal_not_found' then
    raise exception 'Another organization''s proposal was decided under a foreign organization: %', v_refusal;
  end if;
  if pg_temp.decide(v_org, 'ae710000-0000-4000-8000-000000000001', v_first, true) is not null then
    raise exception 'Admin could not take a proposal over';
  end if;
  if (select content || ' v' || version from public.ai_memories where organization_id = v_org::uuid
        and document = 'regeln') is distinct from 'Regel 1 v1'
    or (select mv.source || ' ' || (mv.via ->> 'proposalId') || ' ' || (mv.via ->> 'proposedBy') || ' '
          || (mv.via ->> 'approvedBy')
        from public.ai_memory_versions mv join public.ai_memories m on m.id = mv.memory_id
        where m.organization_id = v_org::uuid and m.document = 'regeln' and mv.version = 1)
      is distinct from 'ki ' || v_first || ' ae710000-0000-4000-8000-000000000002 ae710000-0000-4000-8000-000000000001' then
    raise exception 'A take-over did not write its line as a version naming its proposal';
  end if;
  if pg_temp.decide(v_org, 'ae710000-0000-4000-8000-000000000002', v_first, true)
      is distinct from 'ai_memory_proposal_not_found' then
    raise exception 'A decided proposal was taken over again';
  end if;
  v_refusal := pg_temp.decide(v_org, 'ae710000-0000-4000-8000-000000000002', v_second, false);
  if v_refusal is not null
    or exists (select 1 from public.ai_memory_proposals where id = v_second and expires_at > now())
    or (select version from public.ai_memories where organization_id = v_org::uuid and document = 'regeln')
      is distinct from 1 then
    raise exception 'A rejection changed the document or left the proposal waiting: %', v_refusal;
  end if;
  -- A repeat of a decided proposal's call queues nothing again.
  if pg_temp.propose('ae710000-0000-4000-8000-000000000001', 'call-2', 'Regel 2') is not null
    or (select count(*) from public.ai_memory_proposals
        where organization_id = v_org::uuid and call_key = 'call-2' and expires_at > now()) is distinct from 0 then
    raise exception 'A repeat of a rejected proposal''s call queued it again';
  end if;
  if pg_temp.decide(v_org, 'ae710000-0000-4000-8000-000000000002',
      pg_temp.proposal('call-3'), true)
      is distinct from 'ai_memory_proposal_not_found' then
    raise exception 'An expired proposal was taken over';
  end if;
  if (select pg_catalog.jsonb_array_length(public.read_office_attention_sets(v_org::uuid,
        'ae710000-0000-4000-8000-000000000002', 50) -> 'ai_memory_proposals')) is distinct from 7 then
    raise exception 'Aufgaben do not read exactly the waiting, unexpired proposals';
  end if;
  -- A take-over is checked against the document as it is now: a line it would replace that is gone
  -- since the proposal is refused, and the proposal keeps waiting for a rejection.
  v_stale := public.propose_organization_memory(v_org::uuid, 'ae710000-0000-4000-8000-000000000002',
    'ae710000-0000-4000-8000-000000000020', 'call-stale', 'regeln',
    jsonb_build_object('aktion', 'ersetzen', 'alt', 'Nicht mehr da', 'neu', 'Neu'));
  v_refusal := pg_temp.decide(v_org, 'ae710000-0000-4000-8000-000000000001', v_stale, true);
  if v_refusal is distinct from 'ai_memory_changed'
    or not exists (select 1 from public.ai_memory_proposals where id = v_stale)
    or (select version from public.ai_memories where organization_id = v_org::uuid and document = 'regeln')
      is distinct from 1 then
    raise exception 'A take-over against a changed document was not refused: %', v_refusal;
  end if;
end;
$$;
reset role;

-- A reviewer reads only the waiting proposals: a decided or expired one keeps its call but is never shown.
do $$
begin
  if pg_temp.visible('ae710000-0000-4000-8000-000000000001') is distinct from '1 | 1 | 8' then
    raise exception 'A reviewer reads a decided or expired proposal: %',
      pg_temp.visible('ae710000-0000-4000-8000-000000000001');
  end if;
end;
$$;

-- Admin and Büro write a document by hand or take back a kept version, under the 2,000 bytes a turn loads.
set local role service_role;
do $$
declare
  v_save constant text := 'select public.save_organization_memory(%L, %L, %L, %s, %L, %s)';
  v_org constant text := 'ae710000-0000-4000-8000-000000000010';
  v_refusal text;
begin
  v_refusal := pg_temp.refusal(format(v_save, v_org, 'ae710000-0000-4000-8000-000000000004', 'betrieb', 0,
    'Vom Monteur', 'null'));
  if v_refusal is distinct from 'not_authorized' then
    raise exception 'An employee wrote the organization memory: %', v_refusal;
  end if;
  v_refusal := pg_temp.refusal(format(v_save, v_org, 'ae710000-0000-4000-8000-000000000002', 'regeln', 1,
    repeat('ä', 1001), 'null'));
  if v_refusal is distinct from 'ai_memory_too_large' then
    raise exception 'A document over the 2,000 bytes a turn loads was not refused: %', v_refusal;
  end if;
  v_refusal := pg_temp.refusal(format(v_save, v_org, 'ae710000-0000-4000-8000-000000000002', 'regeln', 1,
    'Von Hand', 'null'));
  v_refusal := coalesce(v_refusal,
    pg_temp.refusal(format(v_save, v_org, 'ae710000-0000-4000-8000-000000000001', 'regeln', 2, null, 1)));
  if v_refusal is not null
    or (select content || ' ' || version from public.ai_memories where organization_id = v_org::uuid
        and document = 'regeln') is distinct from 'Regel 1 3' then
    raise exception 'Admin or Büro could not write a document or take back a version: %', v_refusal;
  end if;
  -- The history says which version a person wrote and which one took an older text back.
  if (select string_agg(kept.source, ' ' order by kept.version) from public.ai_memory_versions kept
      join public.ai_memories memory on memory.id = kept.memory_id
      where memory.organization_id = v_org::uuid and memory.document = 'regeln' and kept.version in (2, 3))
      is distinct from 'person revert' then
    raise exception 'The organization history names the wrong source for a manual or a restored version';
  end if;
  -- A line as long as a document, whatever its JSON escaping takes, can be proposed for removal.
  v_refusal := pg_temp.refusal(format(v_save, v_org, 'ae710000-0000-4000-8000-000000000001', 'regeln', 3,
    repeat('"', 2000), 'null'));
  v_refusal := coalesce(v_refusal,
    pg_temp.refusal(format('select public.propose_organization_memory(%L, %L, %L, %L, %L, %L)', v_org,
      'ae710000-0000-4000-8000-000000000002', 'ae710000-0000-4000-8000-000000000020', 'call-quotes', 'regeln',
      jsonb_build_object('aktion', 'entfernen', 'alt', repeat('"', 2000)))));
  if v_refusal is not null then
    raise exception 'A document-long line of quotes could not be proposed for removal: %', v_refusal;
  end if;
  -- A hand-written line is stored composed (NFC), as the model reads it, so a proposal can name it.
  v_refusal := pg_temp.refusal(format(v_save, v_org, 'ae710000-0000-4000-8000-000000000001', 'regeln', 4,
    U&'Cafe\0301', 'null'));
  if v_refusal is not null
    or (select content from public.ai_memories where organization_id = v_org::uuid and document = 'regeln')
      is distinct from U&'Caf\00E9' then
    raise exception 'A hand-written line was not stored composed: %', v_refusal;
  end if;
end;
$$;
reset role;

-- A suspended Büro member proposes, reviews and writes nothing, and reads nothing.
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
values ('ae710000-0000-4000-8000-000000000010', (select id from public.employee_records
  where organization_id = 'ae710000-0000-4000-8000-000000000010' and user_id = 'ae710000-0000-4000-8000-000000000005'),
  'suspended', now());
set local role service_role;
do $$
begin
  if pg_temp.propose('ae710000-0000-4000-8000-000000000005', 'call-suspended', 'Gesperrt')
      is distinct from 'ai_actor_without_access'
    or pg_temp.decide('ae710000-0000-4000-8000-000000000010', 'ae710000-0000-4000-8000-000000000005',
      pg_temp.proposal('call-4'), true)
      is distinct from 'ai_actor_without_access'
    or pg_temp.refusal(format('select public.save_organization_memory(%L, %L, %L, 3, %L, null)',
      'ae710000-0000-4000-8000-000000000010', 'ae710000-0000-4000-8000-000000000005', 'regeln', 'Gesperrt'))
      is distinct from 'ai_actor_without_access' then
    raise exception 'A suspended Büro member changed the organization memory';
  end if;
end;
$$;
reset role;
do $$
begin
  if pg_temp.visible('ae710000-0000-4000-8000-000000000005') is distinct from '0 | 0 | 0' then
    raise exception 'A suspended Büro member reads the organization memory';
  end if;
end;
$$;

-- Access is read at the time after the locks: a Büro member whose scheduled suspension falls due after
-- the transaction started (scheduled_for is clock_timestamp(), past now()) takes nothing over. Read at
-- now(), the transaction's start, the suspension is still ahead and the take-over would run.
insert into public.personnel_access_lifecycles (
  organization_id, employee_record_id, state, state_effective_at, scheduled_state, scheduled_for
)
values ('ae710000-0000-4000-8000-000000000010', (select id from public.employee_records
  where organization_id = 'ae710000-0000-4000-8000-000000000010' and user_id = 'ae710000-0000-4000-8000-000000000002'),
  'active', now(), 'suspended', clock_timestamp());
set local role service_role;
do $$
declare
  v_refusal text := pg_temp.decide('ae710000-0000-4000-8000-000000000010', 'ae710000-0000-4000-8000-000000000002',
    pg_temp.proposal('call-4'), true);
begin
  if v_refusal is distinct from 'ai_actor_without_access' then
    raise exception 'A scheduled suspension due after the transaction started let a Büro member take over: %',
      v_refusal;
  end if;
end;
$$;
reset role;

rollback;
