-- WerkFlow KI's approvals (migration 20270703090000, werk-flow/werkflow-planning#536,
-- B7 and B19 of #20): a confirm tool's call lands as a pending approval with
-- its thread row; only its author runs it, in its organization, with a
-- manager role and effective access, while the organization's switch is on,
-- before it expires, only once, and a card only one way; the Anfrage holds
-- exactly the approved arguments and its history names the thread and tool
-- call; no client role reads an approval, and it goes with its card row. Runs in one transaction and rolls back.
begin;

do $$
declare
  signature text;
begin
  foreach signature in array array[
    'public.record_ai_approval(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, text, text)',
    'public.read_ai_card(uuid, uuid, uuid, uuid[])',
    'public.decide_ai_card(uuid, uuid, uuid, text, jsonb)',
    'public.read_office_attention_sets(uuid, uuid, integer)'
  ] loop
    if has_function_privilege('anon', signature, 'execute')
      or has_function_privilege('authenticated', signature, 'execute') then
      raise exception 'A client role may execute %', signature;
    end if;
    if not has_function_privilege('service_role', signature, 'execute') then
      raise exception 'service_role lost execute on %', signature;
    end if;
  end loop;
  if has_function_privilege('service_role', 'app_private.lock_ai_approval(uuid, uuid, uuid, text, jsonb)', 'execute')
    or has_function_privilege('service_role', 'app_private.ai_provenance()', 'execute')
    or has_function_privilege('service_role',
      'app_private.close_ai_approval(uuid, uuid, uuid, public.ai_approval_status)', 'execute')
    or has_function_privilege('service_role',
      'app_private.create_client_request_from_ai_approval(uuid, uuid, uuid, jsonb)', 'execute') then
    raise exception 'service_role may take an approval or set provenance outside its change';
  end if;
  if has_table_privilege('authenticated', 'public.ai_approvals', 'SELECT')
    or has_table_privilege('authenticated', 'public.ai_approvals', 'INSERT')
    or has_table_privilege('authenticated', 'public.ai_approvals', 'UPDATE')
    or has_table_privilege('anon', 'public.ai_approvals', 'SELECT') then
    raise exception 'A client role may read or write approvals';
  end if;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('ae600000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-approval-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Freigabe"}', now(), now()),
('ae600000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-approval-buero@example.test', '', now(), '{}',
 '{"first_name":"Büro","last_name":"Freigabe"}', now(), now()),
('ae600000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ai-approval-foreign@example.test', '', now(), '{}',
 '{"first_name":"Fremd","last_name":"Freigabe"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('ae600000-0000-4000-8000-000000000010', 'KI Freigaben', 'ae600000-0000-4000-8000-000000000001', 'AIAPP1'),
('ae600000-0000-4000-8000-000000000011', 'KI Fremd', 'ae600000-0000-4000-8000-000000000003', 'AIAPP2');
insert into public.organization_members (organization_id, user_id, role) values
('ae600000-0000-4000-8000-000000000010', 'ae600000-0000-4000-8000-000000000002', 'buero');

-- Runs the Anfrage capture of an approval as p_actor in p_org; returns the refusal, or null.
create function pg_temp.capture(p_org uuid, p_actor uuid, p_approval uuid, p_arguments jsonb)
returns text language plpgsql as $$
begin
  perform app_private.create_client_request_from_ai_approval(p_org, p_actor, p_approval, p_arguments);
  return null;
exception when raise_exception then
  return sqlerrm;
end;
$$;
-- The key of a named change's row: `mixed:2` is the second change of the card `mixed`.
create function pg_temp.card_key(p_name text) returns text language sql immutable as $$
  select split_part(p_name, ':', 1) || ':tool:' || coalesce(nullif(split_part(p_name, ':', 2), ''), '1');
$$;
-- The verdict of reading the named changes as one card.
create function pg_temp.card_verdict(p_user uuid, p_names text[]) returns text language sql as $$
  select public.read_ai_card('ae600000-0000-4000-8000-000000000010', p_user, 'ae600000-0000-4000-8000-000000000020',
    array(select approval.id from public.ai_approvals approval
      where approval.organization_id = 'ae600000-0000-4000-8000-000000000010'
        and approval.item_key = any(array(select pg_temp.card_key(name) from unnest(p_names) name)))) ->> 'verdict';
$$;
grant execute on function pg_temp.capture(uuid, uuid, uuid, jsonb), pg_temp.card_key(text),
  pg_temp.card_verdict(uuid, text[]) to service_role;

set local role service_role;

select public.set_ai_organization_enabled('ae600000-0000-4000-8000-000000000010',
  'ae600000-0000-4000-8000-000000000001', true);
select * from public.start_ai_turn('ae600000-0000-4000-8000-000000000010',
  'ae600000-0000-4000-8000-000000000002', 'ae600000-0000-4000-8000-000000000020', 'Anfrage',
  'approval-turn', 'Leg eine Anfrage an', 1000000);

do $$
declare
  v_org constant uuid := 'ae600000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae600000-0000-4000-8000-000000000002';
  v_run uuid := (select id from public.ai_runs where organization_id = v_org and idempotency_key = 'approval-turn');
  v_name text;
  v_index integer := 0;
  v_sequence bigint;
  v_saved jsonb;
begin
  -- Each name is its own card, its key the card's turn; the two halves of mixed and refused share one card.
  foreach v_name in array array['approve', 'deny', 'expire', 'collide', 'mixed:1', 'mixed:2', 'refused:1', 'refused:2',
    'aged:1', 'aged:2', 'whole:1', 'whole:2', 'part:1', 'part:2']
  loop
    v_index := v_index + 1;
    v_saved := public.record_ai_approval(v_org, v_author, v_run, pg_temp.card_key(v_name),
      'toolu_' || v_name, 'anfrage_anlegen', case v_name when 'approve' then
        '{"kurzbeschreibung":"Heizung approve","anrufer":"Frau Berger","telefon":"0711 4455667","dringlichkeit":"hoch"}'
        else jsonb_build_object('kurzbeschreibung', 'Heizung ' || v_name) end,
      '{"revision":2,"label":"Anfrage anlegen","control":"confirm","outcome":"ok","approval":{"title":"Neue Anfrage","fields":[]}}',
      'ledger:' || v_index, 'claude-haiku-5-5', 'v1', 'tool_call_anfrage_anlegen_ok');
    v_sequence := (v_saved ->> 'sequence')::bigint;
    if v_sequence is null or v_saved -> 'body' -> 'approval' ->> 'state' is distinct from 'pending' then
      raise exception 'A confirm call wrote no row with its pending approval';
    end if;
  end loop;

  -- A retry of the call, its first answer lost, finds the same approval and row.
  if public.record_ai_approval(v_org, v_author, v_run, 'approve:tool:1', 'toolu_approve', 'anfrage_anlegen',
      '{"kurzbeschreibung":"Heizung approve","anrufer":"Frau Berger","telefon":"0711 4455667","dringlichkeit":"hoch"}',
      '{"revision":2,"label":"Anfrage anlegen","control":"confirm","outcome":"ok","approval":{"title":"Neue Anfrage","fields":[]}}',
      'ledger:1', 'claude-haiku-5-5', 'v1', 'tool_call_anfrage_anlegen_ok') ->> 'sequence'
      is distinct from (v_sequence - 13)::text
    or (select count(*) from public.ai_approvals where organization_id = v_org) <> 14 then
    raise exception 'A retried confirm call did not find its approval and row';
  end if;
  if (select body -> 'approval' ->> 'state' from public.ai_thread_items
      where organization_id = v_org and idempotency_key = 'approve:tool:1') is distinct from 'pending'
    or (select body -> 'approval' ->> 'id' from public.ai_thread_items
      where organization_id = v_org and idempotency_key = 'approve:tool:1')
      is distinct from (select id::text from public.ai_approvals
        where organization_id = v_org and item_key = 'approve:tool:1') then
    raise exception 'The thread row does not show its pending approval';
  end if;
end;
$$;


-- Every approval path takes its locks as the card read does: the switch, the author's membership, then
-- the thread, the order of a turn's start and of a member's removal. A deadlock needs two sessions, so
-- the order is pinned in the definition instead.
do $$
declare
  v_definition text := pg_get_functiondef('public.read_ai_card(uuid, uuid, uuid, uuid[])'::regprocedure);
begin
  if not (position('from public.ai_organization_settings' in v_definition)
      < position('from public.organization_members' in v_definition)
    and position('from public.organization_members' in v_definition)
      < position('from public.ai_threads' in v_definition)
    and position('from public.ai_organization_settings' in v_definition) > 0) then
    raise exception 'The card read does not lock the switch, the membership and the thread in that order';
  end if;
end;
$$;

-- The checks below run as the owner: they call the app_private writes decide_ai_card runs.
reset role;

-- A decision reads its whole card under the thread's lock: not while the turn still runs, not with a
-- waiting change left out, not across cards or for another person.
do $$
declare
  v_org constant uuid := 'ae600000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae600000-0000-4000-8000-000000000002';
  v_admin constant uuid := 'ae600000-0000-4000-8000-000000000001';
begin
  if pg_temp.card_verdict(v_author, array['mixed:1', 'mixed:2']) is distinct from 'card_changed' then
    raise exception 'A card was decided while its turn still ran';
  end if;
  perform public.settle_ai_run(v_org, (select id from public.ai_runs
    where organization_id = v_org and idempotency_key = 'approval-turn'), 'succeeded');
  if pg_temp.card_verdict(v_author, array['mixed:1']) is distinct from 'card_changed'
    or jsonb_array_length(public.read_ai_card(v_org, v_author, 'ae600000-0000-4000-8000-000000000020',
        array(select id from public.ai_approvals where organization_id = v_org and item_key = 'mixed:tool:1'))
        -> 'approvals') is distinct from 2 then
    raise exception 'Half a card was taken, or its refusal did not return the whole card';
  end if;
  -- A settled turn's card is final: no new change joins it, while a retry of a recorded one still answers.
  begin
    perform public.record_ai_approval(v_org, v_author, (select id from public.ai_runs
      where organization_id = v_org and idempotency_key = 'approval-turn'), 'mixed:tool:3', 'toolu_late',
      'anfrage_anlegen', '{"kurzbeschreibung":"Heizung spät"}',
      '{"revision":2,"label":"Anfrage anlegen","control":"confirm","outcome":"ok","approval":{"title":"Neue Anfrage","fields":[]}}',
      'ledger:late', 'claude-haiku-5-5', 'v1', 'tool_call_anfrage_anlegen_ok');
    raise exception 'A change joined a card after its turn settled';
  exception when raise_exception then
    if sqlerrm <> 'ai_run_settled' then raise; end if;
  end;
  if pg_temp.card_verdict(v_author, array['mixed:1', 'mixed:2']) is distinct from 'ok'
    or pg_temp.card_verdict(v_author, array['approve', 'deny']) is distinct from 'not_found'
    or pg_temp.card_verdict(v_admin, array['mixed:1', 'mixed:2']) is distinct from 'not_found' then
    raise exception 'A whole card was refused, or one across cards or of another person was taken';
  end if;
  -- A member suspended after their context was resolved reads no arguments of their card.
  insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
  values (v_org, (select id from public.employee_records where organization_id = v_org and user_id = v_author),
    'suspended', now());
  if pg_temp.card_verdict(v_author, array['mixed:1', 'mixed:2']) is distinct from 'not_found' then
    raise exception 'A suspended author read their card';
  end if;
  delete from public.personnel_access_lifecycles
  where organization_id = v_org
    and employee_record_id = (select id from public.employee_records where organization_id = v_org and user_id = v_author);
end;
$$;

do $$
declare
  v_org constant uuid := 'ae600000-0000-4000-8000-000000000010';
  v_foreign_org constant uuid := 'ae600000-0000-4000-8000-000000000011';
  v_admin constant uuid := 'ae600000-0000-4000-8000-000000000001';
  v_author constant uuid := 'ae600000-0000-4000-8000-000000000002';
  v_approve uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'approve:tool:1');
  v_deny uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'deny:tool:1');
  v_expire uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'expire:tool:1');
  v_collide uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'collide:tool:1');
  v_arguments constant jsonb :=
    '{"kurzbeschreibung":"Heizung approve","anrufer":"Frau Berger","telefon":"0711 4455667","dringlichkeit":"hoch"}';
  v_request public.client_requests;
  v_employee uuid := (select id from public.employee_records
    where organization_id = v_org and user_id = v_author);
  v_refusal text;
  v_first text;
  v_second text;
  v_event public.client_request_events;
begin
  -- Another person of the organization, even its admin, cannot run the author's approval.
  v_refusal := pg_temp.capture(v_org, v_admin, v_approve, v_arguments);
  if v_refusal is distinct from 'ai_approval_not_found' then
    raise exception 'Another person ran the author''s approval: %', v_refusal;
  end if;
  -- A foreign organization's write never reaches it.
  if pg_temp.capture(v_foreign_org, v_author, v_approve, v_arguments) is null then
    raise exception 'The approval ran in a foreign organization';
  end if;
  -- A lower role is refused.
  update public.organization_members set role = 'employee' where organization_id = v_org and user_id = v_author;
  if pg_temp.capture(v_org, v_author, v_approve, v_arguments) is distinct from 'not_authorized' then
    raise exception 'A lowered author ran the approval';
  end if;
  update public.organization_members set role = 'buero' where organization_id = v_org and user_id = v_author;
  -- A suspended author is refused.
  insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
  values (v_org, v_employee, 'suspended', now());
  v_refusal := pg_temp.capture(v_org, v_author, v_approve, v_arguments);
  if v_refusal is distinct from 'ai_actor_without_access' then
    raise exception 'A suspended author ran the approval: %', v_refusal;
  end if;
  delete from public.personnel_access_lifecycles where organization_id = v_org and employee_record_id = v_employee;
  -- Changed and missing arguments run nothing; nor does anything while the organization's switch is off.
  if pg_temp.capture(v_org, v_author, v_approve, '{"kurzbeschreibung":"Heizung anders"}') is distinct from 'ai_approval_changed'
    or pg_temp.capture(v_org, v_author, v_approve, null) is distinct from 'ai_approval_changed' then
    raise exception 'Changed or missing arguments ran the approval';
  end if;
  perform public.set_ai_organization_enabled(v_org, v_admin, false);
  if pg_temp.capture(v_org, v_author, v_approve, v_arguments) is distinct from 'ai_disabled' then
    raise exception 'An approval ran while WerkFlow KI was switched off';
  end if;
  perform public.set_ai_organization_enabled(v_org, v_admin, true);
  if exists (select 1 from public.client_requests where organization_id = v_org) then
    raise exception 'A refused approval left a request';
  end if;

  -- The author's approval runs once; its history row says via WerkFlow KI with the thread and tool call.
  -- Each write is its own statement: Postgres may evaluate the operands of one `or` in any order.
  v_first := app_private.create_client_request_from_ai_approval(v_org, v_author, v_approve, v_arguments) ->> 'created';
  v_second := app_private.create_client_request_from_ai_approval(v_org, v_author, v_approve, v_arguments) ->> 'created';
  if v_first is distinct from 'true' or v_second is distinct from 'false' then
    raise exception 'The author''s approval did not run once, or a repeat said it wrote the request';
  end if;
  if (select count(*) from public.client_requests where organization_id = v_org) <> 1
    or (select count(*) from public.client_request_events where organization_id = v_org) <> 1 then
    raise exception 'A second approve ran the change again';
  end if;
  select request.* into v_request from public.client_requests request where request.organization_id = v_org;
  if v_request.summary is distinct from 'Heizung approve' or v_request.caller_name is distinct from 'Frau Berger'
    or v_request.caller_phone is distinct from '0711 4455667' or v_request.urgency is distinct from 'hoch'
    or v_request.attempt_key is distinct from v_approve or v_request.created_by is distinct from v_author then
    raise exception 'The Anfrage does not hold exactly the approved arguments under the approval as its key';
  end if;
  select event.* into v_event from public.client_request_events event where event.organization_id = v_org;
  if v_event.event_payload -> 'via' ->> 'agent' is distinct from 'werkflow_ki'
    or v_event.event_payload -> 'via' ->> 'threadId' is distinct from 'ae600000-0000-4000-8000-000000000020'
    or v_event.event_payload -> 'via' ->> 'toolCallId' is distinct from 'toolu_approve' then
    raise exception 'The history row does not name WerkFlow KI, its thread and tool call';
  end if;
  if (select status from public.ai_approvals where organization_id = v_org and id = v_approve)
      is distinct from 'executed'
    or (select body -> 'approval' ->> 'state' from public.ai_thread_items
        where organization_id = v_org and idempotency_key = 'approve:tool:1') is distinct from 'executed'
    or (select body -> 'approval' -> 'result' ->> 'href' from public.ai_thread_items
        where organization_id = v_org and idempotency_key = 'approve:tool:1')
      is distinct from (select '/anfragen/' || id from public.client_requests where organization_id = v_org)
    or (select (body ->> 'revision')::integer from public.ai_thread_items
        where organization_id = v_org and idempotency_key = 'approve:tool:1') is distinct from 3 then
    raise exception 'The approval or its row does not show the change it made';
  end if;
  if app_private.close_ai_approval(v_org, v_author, v_approve, 'denied') is distinct from 'executed' then
    raise exception 'A deny reopened an executed approval';
  end if;

  -- A denied approval cannot run.
  v_first := app_private.close_ai_approval(v_org, v_author, v_deny, 'denied');
  v_second := pg_temp.capture(v_org, v_author, v_deny, '{"kurzbeschreibung":"Heizung deny"}');
  if v_first is distinct from 'denied' or v_second is distinct from 'ai_approval_closed' then
    raise exception 'A denied approval ran';
  end if;
  begin
    perform app_private.close_ai_approval(v_org, v_admin, v_expire, 'denied');
    raise exception 'Another person closed the author''s approval';
  exception when raise_exception then
    if sqlerrm <> 'ai_approval_not_found' then raise; end if;
  end;

  -- A capture that already holds the approval's key, such as the form's under a chosen key, blocks it;
  -- the form's own capture names no WerkFlow KI.
  perform public.create_client_request(v_author, v_org, 'Heizung Formular', null, null, null, null, null, null,
    null, null, null, 'sonstiges', 'normal', 'telefon', null, null, null, null, v_collide);
  if pg_temp.capture(v_org, v_author, v_collide, '{"kurzbeschreibung":"Heizung collide"}')
      is distinct from 'ai_approval_key_taken'
    or (select count(*) from public.client_request_events event
        where event.organization_id = v_org and event.event_payload ? 'via') <> 1 then
    raise exception 'An approval ran under a key another capture holds, or the form named WerkFlow KI';
  end if;

  -- A card decided one way takes no other: once a change ran, its sibling is not denied; once one was
  -- denied, its sibling does not run.
  if pg_temp.capture(v_org, v_author, (select id from public.ai_approvals
        where organization_id = v_org and item_key = 'mixed:tool:1'), '{"kurzbeschreibung":"Heizung mixed:1"}') is not null
  then
    raise exception 'The first change of a card did not run';
  end if;
  begin
    perform app_private.close_ai_approval(v_org, v_author, (select id from public.ai_approvals
      where organization_id = v_org and item_key = 'mixed:tool:2'), 'denied');
    raise exception 'A card with a change that ran was denied';
  exception when raise_exception then
    if sqlerrm <> 'ai_card_approved' then raise; end if;
  end;
  -- A card whose only change ran is not denied: the denial is refused, not reported as taken.
  begin
    perform public.decide_ai_card(v_org, v_author, 'ae600000-0000-4000-8000-000000000020', 'deny',
      jsonb_build_object(v_approve, null));
    raise exception 'A card whose change ran was reported as denied';
  exception when raise_exception then
    if sqlerrm <> 'ai_card_approved' then raise; end if;
  end;
  -- A card's decision is one transaction: a denial of a card with a change that ran changes nothing.
  begin
    perform public.decide_ai_card(v_org, v_author, 'ae600000-0000-4000-8000-000000000020', 'deny',
      (select jsonb_object_agg(id, null) from public.ai_approvals
        where organization_id = v_org and item_key like 'mixed:tool:%'));
    raise exception 'A card with a change that ran was denied as a whole';
  exception when raise_exception then
    if sqlerrm <> 'ai_card_approved' then raise; end if;
  end;
  if (select status from public.ai_approvals where organization_id = v_org and item_key = 'mixed:tool:2')
      is distinct from 'pending' then
    raise exception 'A refused card denial left part of it denied';
  end if;
  v_first := public.decide_ai_card(v_org, v_author, 'ae600000-0000-4000-8000-000000000020', 'deny',
    (select jsonb_object_agg(id, null) from public.ai_approvals
      where organization_id = v_org and item_key like 'whole:tool:%')) ->> 'verdict';
  if v_first is distinct from 'ok'
    or (select count(*) from public.ai_approvals
        where organization_id = v_org and item_key like 'whole:tool:%' and status = 'denied') <> 2 then
    raise exception 'A card denial did not deny every change';
  end if;
  -- A role lowered while the person decides refuses the whole decision: the card keeps waiting, and the
  -- restored role decides it.
  update public.organization_members set role = 'employee' where organization_id = v_org and user_id = v_author;
  begin
    perform public.decide_ai_card(v_org, v_author, 'ae600000-0000-4000-8000-000000000020', 'approve',
      (select jsonb_object_agg(id, arguments) from public.ai_approvals
        where organization_id = v_org and item_key like 'aged:tool:%'));
    raise exception 'A lowered author decided a card';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  update public.organization_members set role = 'buero' where organization_id = v_org and user_id = v_author;
  if exists (select 1 from public.ai_approvals
      where organization_id = v_org and item_key like 'aged:tool:%' and status <> 'pending') then
    raise exception 'A refused decision left part of a card decided';
  end if;
  -- An approved card runs each change on its own: one with arguments that no longer parse ends as failed,
  -- the other runs; with the switch off nothing changes.
  perform public.set_ai_organization_enabled(v_org, 'ae600000-0000-4000-8000-000000000001', false);
  begin
    perform public.decide_ai_card(v_org, v_author, 'ae600000-0000-4000-8000-000000000020', 'approve',
      (select jsonb_object_agg(id, arguments) from public.ai_approvals
        where organization_id = v_org and item_key like 'part:tool:%'));
    raise exception 'A card ran while WerkFlow KI was switched off';
  exception when raise_exception then
    if sqlerrm <> 'ai_disabled' then raise; end if;
  end;
  perform public.set_ai_organization_enabled(v_org, 'ae600000-0000-4000-8000-000000000001', true);
  v_first := jsonb_array_length(public.decide_ai_card(v_org, v_author, 'ae600000-0000-4000-8000-000000000020',
    'approve', (select jsonb_object_agg(id, case when item_key = 'part:tool:1' then null else arguments end)
      from public.ai_approvals where organization_id = v_org and item_key like 'part:tool:%')) -> 'written');
  if v_first is distinct from '1'
    or (select status from public.ai_approvals where organization_id = v_org and item_key = 'part:tool:1')
      is distinct from 'failed'
    or (select status from public.ai_approvals where organization_id = v_org and item_key = 'part:tool:2')
      is distinct from 'executed' then
    raise exception 'One refused change of a card kept the others from running, or did not end as failed';
  end if;
  v_first := app_private.close_ai_approval(v_org, v_author, (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'refused:tool:1'), 'denied');
  v_second := pg_temp.capture(v_org, v_author, (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'refused:tool:2'), '{"kurzbeschreibung":"Heizung refused:2"}');
  if v_first is distinct from 'denied' or v_second is distinct from 'ai_card_denied' then
    raise exception 'A change of a denied card ran';
  end if;

  -- An expired approval cannot run, and closes as expired.
  begin
    perform app_private.close_ai_approval(v_org, v_author, v_expire, 'expired');
    raise exception 'An open approval closed as expired';
  exception when raise_exception then
    if sqlerrm <> 'ai_approval_not_expired' then raise; end if;
  end;
end;
$$;

-- Time passes the third approval's expiry.
update public.ai_approvals set expires_at = now() - interval '1 minute'
where organization_id = 'ae600000-0000-4000-8000-000000000010' and item_key in ('expire:tool:1', 'aged:tool:2');

do $$
declare
  v_org constant uuid := 'ae600000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae600000-0000-4000-8000-000000000002';
  v_expire uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'expire:tool:1');
  v_first text;
  v_second text;
begin
  v_first := pg_temp.capture(v_org, v_author, v_expire, '{"kurzbeschreibung":"Heizung expire"}');
  v_second := app_private.close_ai_approval(v_org, v_author, v_expire, 'denied');
  if v_first is distinct from 'ai_approval_expired' or v_second is distinct from 'expired' then
    raise exception 'An expired approval ran or did not close as expired';
  end if;
  -- The author's Aufgaben hold exactly their open, unexpired approvals, each with its card's title;
  -- another person of the organization, its admin too, gets none of them.
  if jsonb_array_length(public.read_office_attention_sets(v_org, v_author, 50) -> 'ai_approvals')
      is distinct from (select count(*)::integer from public.ai_approvals
        where organization_id = v_org and user_id = v_author and status = 'pending' and expires_at > now())
    or (select count(*) from public.ai_approvals
        where organization_id = v_org and user_id = v_author and status = 'pending' and expires_at > now()) = 0
    or jsonb_array_length(public.read_office_attention_sets(v_org, 'ae600000-0000-4000-8000-000000000001', 50)
        -> 'ai_approvals') is distinct from 0 then
    raise exception 'Aufgaben do not hold exactly the author''s open approvals';
  end if;
  if exists (
    select 1 from jsonb_array_elements(public.read_office_attention_sets(v_org, v_author, 50) -> 'ai_approvals') entry
    where entry ->> 'title' is distinct from 'Neue Anfrage'
  ) then
    raise exception 'An Aufgaben entry lost its card title';
  end if;
  -- While WerkFlow KI is switched off, no card can be decided, so none is a task.
  perform public.set_ai_organization_enabled(v_org, 'ae600000-0000-4000-8000-000000000001', false);
  if jsonb_array_length(public.read_office_attention_sets(v_org, v_author, 50) -> 'ai_approvals') is distinct from 0 then
    raise exception 'A switched-off organization kept WerkFlow KI tasks';
  end if;
  perform public.set_ai_organization_enabled(v_org, 'ae600000-0000-4000-8000-000000000001', true);
  -- An expired change no longer waits: the card's other change is decided without it.
  if pg_temp.card_verdict(v_author, array['aged:1']) is distinct from 'ok' then
    raise exception 'An expired change kept its card from being decided';
  end if;
end;
$$;

-- An approval goes with its card row, as the retention job deletes rows after 12 months.
reset role;
delete from public.ai_thread_items
where organization_id = 'ae600000-0000-4000-8000-000000000010' and idempotency_key = 'deny:tool:1';
do $$
begin
  if exists (select 1 from public.ai_approvals
      where organization_id = 'ae600000-0000-4000-8000-000000000010' and item_key = 'deny:tool:1') then
    raise exception 'An approval outlived its card row';
  end if;
end;
$$;

rollback;
