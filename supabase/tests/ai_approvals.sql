-- WerkFlow KI's approvals (migration 20270703090000, werk-flow/werkflow-planning#536,
-- B7 and B19 of #20): a confirm tool's call lands as a pending approval with
-- its thread row; only its author runs it, in its organization, with a
-- manager role and effective access, for exactly the approved arguments,
-- before it expires, and only once; the Anfrage's history names the thread
-- and tool call; the author alone reads it. Runs in one transaction and
-- rolls back.
begin;

do $$
declare
  signature text;
begin
  foreach signature in array array[
    'public.record_ai_approval(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, text, text)',
    'public.close_ai_approval(uuid, uuid, uuid, public.ai_approval_status)'
  ] loop
    if has_function_privilege('anon', signature, 'execute')
      or has_function_privilege('authenticated', signature, 'execute') then
      raise exception 'A client role may execute %', signature;
    end if;
    if not has_function_privilege('service_role', signature, 'execute') then
      raise exception 'service_role lost execute on %', signature;
    end if;
  end loop;
  if has_function_privilege('service_role',
      'app_private.consume_ai_approval(uuid, uuid, uuid, text, jsonb, jsonb)', 'execute') then
    raise exception 'service_role may take an approval outside its change';
  end if;
  if has_table_privilege('authenticated', 'public.ai_approvals', 'INSERT')
    or has_table_privilege('authenticated', 'public.ai_approvals', 'UPDATE')
    or has_table_privilege('anon', 'public.ai_approvals', 'SELECT') then
    raise exception 'A client role may write approvals, or anon may read them';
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
create function pg_temp.capture(p_org uuid, p_actor uuid, p_approval uuid, p_arguments jsonb, p_key uuid)
returns text language plpgsql as $$
begin
  perform public.create_client_request(p_actor, p_org, 'Heizung', null, null, null, null, null, null, null,
    null, null, 'sonstiges', 'normal', 'telefon', null, null, null, null, p_key, p_approval, p_arguments);
  return null;
exception when raise_exception then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.capture(uuid, uuid, uuid, jsonb, uuid) to service_role;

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
  foreach v_name in array array['approve', 'deny', 'expire'] loop
    v_index := v_index + 1;
    v_saved := public.record_ai_approval(v_org, v_author, v_run, 'approval-turn:tool:' || v_index,
      'toolu_' || v_name, 'anfrage_anlegen', jsonb_build_object('kurzbeschreibung', 'Heizung ' || v_name),
      '{"revision":2,"label":"Anfrage anlegen","control":"confirm","outcome":"ok","approval":{"title":"Neue Anfrage","fields":[]}}',
      'approval-turn:tool:' || v_index, 'claude-haiku-5-5', 'v1', 'tool_call_anfrage_anlegen_ok');
    v_sequence := (v_saved ->> 'sequence')::bigint;
    if v_sequence is null or v_saved -> 'body' -> 'approval' ->> 'state' is distinct from 'pending' then
      raise exception 'A confirm call wrote no row with its pending approval';
    end if;
  end loop;

  -- A retry of the call, its first answer lost, finds the same approval and row.
  if public.record_ai_approval(v_org, v_author, v_run, 'approval-turn:tool:1', 'toolu_approve', 'anfrage_anlegen',
      '{"kurzbeschreibung":"Heizung approve"}',
      '{"revision":2,"label":"Anfrage anlegen","control":"confirm","outcome":"ok","approval":{"title":"Neue Anfrage","fields":[]}}',
      'approval-turn:tool:1', 'claude-haiku-5-5', 'v1', 'tool_call_anfrage_anlegen_ok') ->> 'sequence'
      is distinct from (v_sequence - 2)::text
    or (select count(*) from public.ai_approvals where organization_id = v_org) <> 3 then
    raise exception 'A retried confirm call did not find its approval and row';
  end if;
  if (select body -> 'approval' ->> 'state' from public.ai_thread_items
      where organization_id = v_org and idempotency_key = 'approval-turn:tool:1') is distinct from 'pending'
    or (select body -> 'approval' ->> 'id' from public.ai_thread_items
      where organization_id = v_org and idempotency_key = 'approval-turn:tool:1')
      is distinct from (select id::text from public.ai_approvals
        where organization_id = v_org and item_key = 'approval-turn:tool:1') then
    raise exception 'The thread row does not show its pending approval';
  end if;
end;
$$;


do $$
declare
  v_org constant uuid := 'ae600000-0000-4000-8000-000000000010';
  v_foreign_org constant uuid := 'ae600000-0000-4000-8000-000000000011';
  v_admin constant uuid := 'ae600000-0000-4000-8000-000000000001';
  v_author constant uuid := 'ae600000-0000-4000-8000-000000000002';
  v_approve uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'approval-turn:tool:1');
  v_deny uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'approval-turn:tool:2');
  v_expire uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'approval-turn:tool:3');
  v_arguments constant jsonb := '{"kurzbeschreibung":"Heizung approve"}';
  v_employee uuid := (select id from public.employee_records
    where organization_id = v_org and user_id = v_author);
  v_refusal text;
  v_event public.client_request_events;
begin
  -- Another person of the organization, even its admin, cannot run the author's approval.
  v_refusal := pg_temp.capture(v_org, v_admin, v_approve, v_arguments, v_approve);
  if v_refusal is distinct from 'ai_approval_not_found' then
    raise exception 'Another person ran the author''s approval: %', v_refusal;
  end if;
  -- A foreign organization's write never reaches it.
  if pg_temp.capture(v_foreign_org, v_author, v_approve, v_arguments, v_approve) is null then
    raise exception 'The approval ran in a foreign organization';
  end if;
  -- A lower role is refused.
  update public.organization_members set role = 'employee' where organization_id = v_org and user_id = v_author;
  if pg_temp.capture(v_org, v_author, v_approve, v_arguments, v_approve) is distinct from 'not_authorized' then
    raise exception 'A lowered author ran the approval';
  end if;
  update public.organization_members set role = 'buero' where organization_id = v_org and user_id = v_author;
  -- A suspended author is refused.
  insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
  values (v_org, v_employee, 'suspended', now());
  v_refusal := pg_temp.capture(v_org, v_author, v_approve, v_arguments, v_approve);
  if v_refusal is distinct from 'ai_actor_without_access' then
    raise exception 'A suspended author ran the approval: %', v_refusal;
  end if;
  delete from public.personnel_access_lifecycles where organization_id = v_org and employee_record_id = v_employee;
  -- Changed arguments, and a key other than the approval's, run nothing.
  if pg_temp.capture(v_org, v_author, v_approve, '{"kurzbeschreibung":"Heizung anders"}', v_approve)
      is distinct from 'ai_approval_changed'
    or pg_temp.capture(v_org, v_author, v_approve, v_arguments, gen_random_uuid()) is distinct from 'invalid_input' then
    raise exception 'Changed arguments or another key ran the approval';
  end if;
  if exists (select 1 from public.client_requests where organization_id = v_org) then
    raise exception 'A refused approval left a request';
  end if;

  -- The author's approval runs once; its history row says via WerkFlow KI with the thread and tool call.
  if pg_temp.capture(v_org, v_author, v_approve, v_arguments, v_approve) is not null
    or pg_temp.capture(v_org, v_author, v_approve, v_arguments, v_approve) is not null then
    raise exception 'The author''s approval did not run';
  end if;
  if (select count(*) from public.client_requests where organization_id = v_org) <> 1
    or (select count(*) from public.client_request_events where organization_id = v_org) <> 1 then
    raise exception 'A second approve ran the change again';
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
        where organization_id = v_org and idempotency_key = 'approval-turn:tool:1') is distinct from 'executed'
    or (select body -> 'approval' -> 'result' ->> 'href' from public.ai_thread_items
        where organization_id = v_org and idempotency_key = 'approval-turn:tool:1')
      is distinct from (select '/anfragen/' || id from public.client_requests where organization_id = v_org)
    or (select (body ->> 'revision')::integer from public.ai_thread_items
        where organization_id = v_org and idempotency_key = 'approval-turn:tool:1') is distinct from 3 then
    raise exception 'The approval or its row does not show the change it made';
  end if;
  if public.close_ai_approval(v_org, v_author, v_approve, 'denied') is distinct from 'executed' then
    raise exception 'A deny reopened an executed approval';
  end if;

  -- A denied approval cannot run.
  if public.close_ai_approval(v_org, v_author, v_deny, 'denied') is distinct from 'denied'
    or pg_temp.capture(v_org, v_author, v_deny, '{"kurzbeschreibung":"Heizung deny"}', v_deny)
      is distinct from 'ai_approval_closed' then
    raise exception 'A denied approval ran';
  end if;
  begin
    perform public.close_ai_approval(v_org, v_admin, v_expire, 'denied');
    raise exception 'Another person closed the author''s approval';
  exception when raise_exception then
    if sqlerrm <> 'ai_approval_not_found' then raise; end if;
  end;

  -- An expired approval cannot run, and closes as expired.
  begin
    perform public.close_ai_approval(v_org, v_author, v_expire, 'expired');
    raise exception 'An open approval closed as expired';
  exception when raise_exception then
    if sqlerrm <> 'ai_approval_not_expired' then raise; end if;
  end;
end;
$$;

-- Time passes the third approval's expiry.
reset role;
update public.ai_approvals set expires_at = now() - interval '1 minute'
where organization_id = 'ae600000-0000-4000-8000-000000000010' and item_key = 'approval-turn:tool:3';
set local role service_role;

do $$
declare
  v_org constant uuid := 'ae600000-0000-4000-8000-000000000010';
  v_author constant uuid := 'ae600000-0000-4000-8000-000000000002';
  v_expire uuid := (select id from public.ai_approvals
    where organization_id = v_org and item_key = 'approval-turn:tool:3');
begin
  if pg_temp.capture(v_org, v_author, v_expire, '{"kurzbeschreibung":"Heizung expire"}', v_expire)
      is distinct from 'ai_approval_expired'
    or public.close_ai_approval(v_org, v_author, v_expire, 'denied') is distinct from 'expired' then
    raise exception 'An expired approval ran or did not close as expired';
  end if;
end;
$$;

-- The author reads their approvals; the organization's admin reads none.
reset role;
select set_config('request.jwt.claims', '{"sub":"ae600000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.ai_approvals) <> 3 then
    raise exception 'The author cannot read their approvals';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claims', '{"sub":"ae600000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from public.ai_approvals) then
    raise exception 'An admin reads another person''s approvals';
  end if;
end;
$$;

rollback;
