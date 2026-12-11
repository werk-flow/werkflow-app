-- A Zeitkorrektur's operation id answers only the content and the actor it
-- was first filed with: the wrapper claims it with
-- app_private.claim_write_attempt. The same request answers replayed; another
-- request or another actor raises attempt_changed; another organization, or
-- an id another correction call used, raises
-- time_correction_idempotency_conflict. An operation filed before the claim
-- existed still answers replayed. A new request with a recorded or proposed
-- fact in a closed month is refused with period_closed, and one on a source an
-- approved correction already applied with time_correction_source_already_applied.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
(
  '71500000-0000-4000-8000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'c14-admin@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Admin","last_name":"Muster"}'::jsonb, now(), now()
),
(
  '71500000-0000-4000-8000-000000000002',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'c14-employee@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Erika","last_name":"Muster"}'::jsonb, now(), now()
),
(
  '71500000-0000-4000-8000-000000000003',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'c14-coworker@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Max","last_name":"Muster"}'::jsonb, now(), now()
);

insert into public.organizations (id, name, admin_id, unique_code)
values (
  '71500000-0000-4000-8000-000000000010', 'Beispiel Haustechnik',
  '71500000-0000-4000-8000-000000000001', 'C14CLAIM'
);
insert into public.organization_members (organization_id, user_id, role)
values
  ('71500000-0000-4000-8000-000000000010', '71500000-0000-4000-8000-000000000002', 'employee'),
  ('71500000-0000-4000-8000-000000000010', '71500000-0000-4000-8000-000000000003', 'employee');

-- A closed September. Its close version only satisfies the closed state's
-- constraint; the replica role skips the foreign keys to a calculation.
set local session_replication_role = replica;
insert into public.time_periods (
  id, organization_id, period_start_date, period_end_date, prepared_by, state, current_close_version_id
) values (
  '71500000-0000-4000-8000-000000000030', '71500000-0000-4000-8000-000000000010', '2026-09-01', '2026-09-30',
  '71500000-0000-4000-8000-000000000001', 'closed', '71500000-0000-4000-8000-000000000032'
);
insert into public.time_period_close_versions (
  id, organization_id, period_id, calculation_id, closed_by, version, source_fingerprint,
  opening_balance_total_minutes, period_delta_total_minutes, closing_balance_total_minutes
) values (
  '71500000-0000-4000-8000-000000000032', '71500000-0000-4000-8000-000000000010',
  '71500000-0000-4000-8000-000000000030', '71500000-0000-4000-8000-000000000031',
  '71500000-0000-4000-8000-000000000001', 1, repeat('a', 64), 0, 0, 0
);
set local session_replication_role = origin;

-- A request filed before the claim existed: the request function itself,
-- without the wrapper, leaves an event and no claim.
select app_private.p1_22_create_time_correction_request_impl(
  '71500000-0000-4000-8000-000000000010',
  (select id from public.employee_records
    where organization_id = '71500000-0000-4000-8000-000000000010'
      and user_id = '71500000-0000-4000-8000-000000000002'),
  '71500000-0000-4000-8000-000000000002',
  '71500000-0000-4000-8000-000000000026',
  'add', 'Vor dem Claim gestellt', repeat('9', 64), repeat('b', 64),
  '{"schemaVersion":1,"facts":[]}'::jsonb, '{"schemaVersion":1,"facts":[]}'::jsonb, '[]'::jsonb, '{}'::jsonb
);

create function pg_temp.file_request(
  p_actor_id uuid,
  p_operation_id uuid,
  p_reason text,
  p_request jsonb,
  p_proposed_snapshot jsonb default '{"schemaVersion":1,"facts":[]}'::jsonb,
  p_before_snapshot jsonb default '{"schemaVersion":1,"facts":[]}'::jsonb,
  p_kind text default 'add',
  p_source_scope_key text default repeat('a', 64)
) returns jsonb language sql as $$
  select public.create_time_correction_request(
    p_organization_id => '71500000-0000-4000-8000-000000000010',
    p_subject_employee_record_id => (
      select id from public.employee_records
      where organization_id = '71500000-0000-4000-8000-000000000010' and user_id = p_actor_id
    ),
    p_actor_id => p_actor_id,
    p_operation_id => p_operation_id,
    p_kind => p_kind,
    p_reason => p_reason,
    p_source_scope_key => p_source_scope_key,
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => p_before_snapshot,
    p_proposed_snapshot => p_proposed_snapshot,
    p_sources => '[]'::jsonb,
    p_request => p_request
  );
$$;

-- The error a call raises, or null when it files or replays.
create function pg_temp.refusal(
  p_actor_id uuid,
  p_operation_id uuid,
  p_request jsonb,
  p_proposed_snapshot jsonb default '{"schemaVersion":1,"facts":[]}'::jsonb,
  p_before_snapshot jsonb default '{"schemaVersion":1,"facts":[]}'::jsonb,
  p_kind text default 'add'
) returns text language plpgsql as $$
begin
  perform pg_temp.file_request(
    p_actor_id, p_operation_id, 'Einstempeln vergessen', p_request,
    p_proposed_snapshot, p_before_snapshot, p_kind, repeat('c', 64)
  );
  return null;
exception when others then
  return sqlerrm;
end;
$$;
-- New functions are closed by default (migration 20261015100100).
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;

do $$
declare
  v_employee constant uuid := '71500000-0000-4000-8000-000000000002';
  v_coworker constant uuid := '71500000-0000-4000-8000-000000000003';
  v_claimed constant uuid := '71500000-0000-4000-8000-000000000020';
  v_legacy constant uuid := '71500000-0000-4000-8000-000000000021';
  v_request constant jsonb := '{"kind":"add","reason":"Einstempeln vergessen"}';
  v_first jsonb;
  v_result jsonb;
begin
  -- A first submission records its request.
  v_first := pg_temp.file_request(v_employee, v_claimed, 'Einstempeln vergessen', v_request);
  if v_first ->> 'status' is distinct from 'submitted'
    or (v_first ->> 'replayed')::boolean is distinct from false
  then
    raise exception 'the first submission was not recorded';
  end if;

  -- The same operation id with the same request is a resend: replayed, nothing new.
  v_result := pg_temp.file_request(v_employee, v_claimed, 'Einstempeln vergessen', v_request);
  if (v_result ->> 'replayed')::boolean is not true
    or v_result ->> 'requestId' is distinct from v_first ->> 'requestId'
  then raise exception 'a resend of the same request was not replayed'; end if;

  -- Other content under the same operation id is no resend, and another
  -- actor never learns the result of this person's operation.
  if pg_temp.refusal(v_employee, v_claimed, '{"kind":"add","reason":"Anders"}') is distinct from 'attempt_changed' then
    raise exception 'another request under a filed operation id was answered';
  end if;
  if pg_temp.refusal(v_coworker, v_claimed, v_request) is distinct from 'attempt_changed' then
    raise exception 'another actor under a filed operation id was answered';
  end if;
  if (select count(*) from public.time_correction_requests
      where organization_id = '71500000-0000-4000-8000-000000000010') <> 2
  then raise exception 'a refused resend recorded a request'; end if;

  -- An operation filed before the claim existed still answers replayed, and
  -- only to its own actor.
  v_result := pg_temp.file_request(v_employee, '71500000-0000-4000-8000-000000000026', 'Vor dem Claim gestellt', v_request);
  if (v_result ->> 'replayed')::boolean is not true then
    raise exception 'an operation filed before the claim was not replayed';
  end if;
  if pg_temp.refusal(v_coworker, '71500000-0000-4000-8000-000000000027', v_request) is not null then
    raise exception 'a fresh operation of the coworker was refused';
  end if;

  -- The deployed build's 12-argument call still files a request, and its resend replays.
  for i in 1..2 loop
    v_result := public.create_time_correction_request(
      p_organization_id => '71500000-0000-4000-8000-000000000010',
      p_subject_employee_record_id => (
        select id from public.employee_records
        where organization_id = '71500000-0000-4000-8000-000000000010' and user_id = v_employee
      ),
      p_actor_id => v_employee,
      p_operation_id => v_legacy,
      p_kind => 'add',
      p_reason => 'Ausstempeln vergessen',
      p_source_scope_key => repeat('e', 64),
      p_source_fingerprint => repeat('b', 64),
      p_before_snapshot => '{"schemaVersion":1,"facts":[]}'::jsonb,
      p_proposed_snapshot => '{"schemaVersion":1,"facts":[]}'::jsonb,
      p_sources => '[]'::jsonb,
      p_responsibility_snapshot => '{}'::jsonb
    );
    if (v_result ->> 'replayed')::boolean is distinct from (i = 2) then
      raise exception 'the 12-argument call answered replayed=% on call %', v_result ->> 'replayed', i;
    end if;
  end loop;

  -- A request that is no object is refused before anything is read.
  if pg_temp.refusal(v_employee, '71500000-0000-4000-8000-000000000022', '[]') is distinct from 'time_correction_invalid_input' then
    raise exception 'a request that is no object was accepted';
  end if;

  -- 23:30 in Berlin on the last day of the closed September: refused, nothing filed.
  if pg_temp.refusal(v_employee, '71500000-0000-4000-8000-000000000023', v_request,
      '{"schemaVersion":1,"facts":[{"timestamp":"2026-09-30T21:30:00Z"}]}'::jsonb) is distinct from 'period_closed'
  then raise exception 'a proposal in a closed month was not refused with period_closed'; end if;
  if exists (select 1 from public.time_correction_events
      where organization_id = '71500000-0000-4000-8000-000000000010'
        and operation_id = '71500000-0000-4000-8000-000000000023')
  then raise exception 'a refused proposal in a closed month left an event'; end if;
  -- A clock-out at Berlin midnight closes the day before, as on application:
  -- the end of August 31 files although September is closed, while a clock-in
  -- at that midnight, and a break end at the midnight that closes September 30,
  -- are refused.
  begin
    v_result := pg_temp.file_request(v_employee, '71500000-0000-4000-8000-000000000028', 'Einstempeln vergessen',
      v_request, '{"schemaVersion":1,"facts":[{"entryType":"clock_out","timestamp":"2026-08-31T22:00:00Z"}]}'::jsonb,
      p_source_scope_key => repeat('d', 64));
  exception when others then
    raise exception 'a clock-out at the midnight that closes an open day was refused: %', sqlerrm;
  end;
  if v_result ->> 'status' is distinct from 'submitted'
  then raise exception 'a clock-out at the midnight that closes an open day was not filed'; end if;
  if pg_temp.refusal(v_employee, '71500000-0000-4000-8000-000000000029', v_request,
      '{"schemaVersion":1,"facts":[{"entryType":"clock_in","timestamp":"2026-08-31T22:00:00Z"}]}'::jsonb)
    is distinct from 'period_closed'
  then raise exception 'a clock-in at the midnight that opens a closed month was not refused'; end if;
  if pg_temp.refusal(v_employee, '71500000-0000-4000-8000-00000000002a', v_request,
      '{"schemaVersion":1,"facts":[{"entryType":"break_end","timestamp":"2026-09-30T22:00:00Z"}]}'::jsonb)
    is distinct from 'period_closed'
  then raise exception 'a break end at the midnight that closes a closed day was not refused'; end if;
  -- A deletion proposes nothing; its recorded fact in the closed month is refused too.
  if pg_temp.refusal(v_employee, '71500000-0000-4000-8000-000000000025', v_request,
      '{"schemaVersion":1,"facts":[]}'::jsonb,
      '{"schemaVersion":1,"facts":[{"timestamp":"2026-09-15T06:00:00Z"}]}'::jsonb, 'delete') is distinct from 'period_closed'
  then raise exception 'a deletion in a closed month was not refused with period_closed'; end if;

  -- A withdrawal's operation id is no filing to replay, even for its own actor.
  perform public.withdraw_time_correction(
    (v_first ->> 'requestId')::uuid, v_employee, '71500000-0000-4000-8000-000000000024'
  );
  if pg_temp.refusal(v_employee, '71500000-0000-4000-8000-000000000024', v_request)
    is distinct from 'time_correction_idempotency_conflict'
  then raise exception 'a withdrawal''s operation id was answered as a filing'; end if;
end;
$$;

reset role;

-- The claims are read here as the test owner: the service role has no access to them.
do $$
begin
  if (select operation from app_private.write_attempts
      where organization_id = '71500000-0000-4000-8000-000000000010'
        and attempt_key = '71500000-0000-4000-8000-000000000020') is distinct from 'create_time_correction_request'
  then raise exception 'the first submission left no claim'; end if;
  if exists (select 1 from app_private.write_attempts
      where organization_id = '71500000-0000-4000-8000-000000000010'
        and attempt_key = '71500000-0000-4000-8000-000000000023')
  then raise exception 'a refused request kept its claim'; end if;
end;
$$;

-- Only the service role executes the wrapper.
do $$
begin
  if has_function_privilege('anon',
      'public.create_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb)',
      'execute')
    or has_function_privilege('authenticated',
      'public.create_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb)',
      'execute')
    or not has_function_privilege('service_role',
      'public.create_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb)',
      'execute')
  then raise exception 'the correction request wrapper has the wrong grants'; end if;
  if (select prosecdef from pg_proc where oid = 'public.create_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb)'::regprocedure)
  then raise exception 'the claiming wrapper runs as its owner'; end if;
  -- The filing step is the only way past the request function, which the
  -- service role still cannot call.
  if has_function_privilege('anon',
      'app_private.file_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb)',
      'execute')
    or has_function_privilege('authenticated',
      'app_private.file_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb)',
      'execute')
    or has_function_privilege('service_role',
      'app_private.p1_22_create_time_correction_request_impl(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb)',
      'execute')
  then raise exception 'the filing step or the request function has the wrong grants'; end if;
end;
$$;

-- A direct call of the filing step skips only the claim: it still refuses a
-- caller outside the organization.
set local role service_role;
do $$
begin
  perform app_private.file_time_correction_request(
    '71500000-0000-4000-8000-000000000010', '71500000-0000-4000-8000-000000000011',
    '71500000-0000-4000-8000-0000000000ff', '71500000-0000-4000-8000-0000000000fe',
    'add', 'Fremder Aufruf', 'scope', repeat('a', 64),
    '{"schemaVersion":1,"facts":[]}', '{"schemaVersion":1,"facts":[]}', '[]', '{}'
  );
  raise exception 'the filing step filed for a caller outside the organization';
exception when others then
  if sqlerrm <> 'time_correction_not_a_member' then raise; end if;
end;
$$;
reset role;

-- A source an approved correction already applied keeps its version, so a
-- new request on it is refused at filing with
-- time_correction_source_already_applied, as its approval would be: a raw
-- entry, and an earlier application a later one applied. A request filed
-- before that approval still answers its resend, and its approval is still
-- refused by the applied-source guard.
insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status)
values (
  '71500000-0000-4000-8000-000000000040', '71500000-0000-4000-8000-000000000002',
  '71500000-0000-4000-8000-000000000010', 'clock_in', '2026-10-05T06:00:00Z', true, 'approved'
);

create function pg_temp.timeline_fence() returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '71500000-0000-4000-8000-000000000010'), 0));
$$;

-- Files a deletion of one source by the employee; null when it raises.
create function pg_temp.file_on_source(
  p_operation_id uuid,
  p_source_kind text,
  p_source_id uuid,
  p_scope_key text
) returns jsonb language plpgsql as $$
declare
  v_version text;
begin
  perform set_config('TimeZone', 'UTC', true);
  if p_source_kind = 'legacy_entry' then
    select updated_at::text into v_version from public.time_entries where id = p_source_id;
  else
    select source_fingerprint into v_version from public.time_correction_applications where id = p_source_id;
  end if;
  return public.create_time_correction_request(
    p_organization_id => '71500000-0000-4000-8000-000000000010',
    p_subject_employee_record_id => (
      select id from public.employee_records
      where organization_id = '71500000-0000-4000-8000-000000000010'
        and user_id = '71500000-0000-4000-8000-000000000002'
    ),
    p_actor_id => '71500000-0000-4000-8000-000000000002',
    p_operation_id => p_operation_id,
    p_kind => 'delete',
    p_reason => 'Doppelt gestempelt',
    p_source_scope_key => p_scope_key,
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => '{"schemaVersion":1,"facts":[]}'::jsonb,
    p_proposed_snapshot => '{"schemaVersion":1,"facts":[]}'::jsonb,
    p_sources => jsonb_build_array(jsonb_build_object('kind', p_source_kind, 'id', p_source_id, 'version', v_version)),
    p_responsibility_snapshot => pg_temp.timeline_fence(),
    p_request => jsonb_build_object('source', p_source_id, 'operation', p_operation_id)
  );
end;
$$;

-- The error a filing raises, or null when it files or replays.
create function pg_temp.source_refusal(
  p_operation_id uuid,
  p_source_kind text,
  p_source_id uuid,
  p_scope_key text
) returns text language plpgsql as $$
begin
  perform pg_temp.file_on_source(p_operation_id, p_source_kind, p_source_id, p_scope_key);
  return null;
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.approve(p_request_id uuid, p_operation_id uuid) returns jsonb language sql as $$
  select public.decide_time_correction(
    p_request_id, '71500000-0000-4000-8000-000000000001', p_operation_id, 1, 'approve', null,
    '{"mode":"role_default","role":"admin"}'::jsonb || pg_temp.timeline_fence()
  );
$$;
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;
do $$
declare
  v_entry constant uuid := '71500000-0000-4000-8000-000000000040';
  v_first uuid;
  v_earlier uuid;
  v_application uuid;
  v_chained uuid;
  v_chained_earlier uuid;
  v_result jsonb;
begin
  -- Two requests on the raw entry, both filed before either is approved.
  v_first := (pg_temp.file_on_source('71500000-0000-4000-8000-000000000041', 'legacy_entry', v_entry, repeat('1', 64)) ->> 'requestId')::uuid;
  v_earlier := (pg_temp.file_on_source('71500000-0000-4000-8000-000000000042', 'legacy_entry', v_entry, repeat('2', 64)) ->> 'requestId')::uuid;
  perform pg_temp.approve(v_first, '71500000-0000-4000-8000-000000000043');
  select id into v_application from public.time_correction_applications where request_id = v_first;
  if v_application is null then raise exception 'the first request on the raw entry was not applied'; end if;

  -- The raw entry is superseded: a new request on it is refused and files nothing.
  if pg_temp.source_refusal('71500000-0000-4000-8000-000000000044', 'legacy_entry', v_entry, repeat('3', 64))
    is distinct from 'time_correction_source_already_applied'
  then raise exception 'a new request on an applied raw entry was not refused'; end if;
  if exists (select 1 from public.time_correction_events where operation_id = '71500000-0000-4000-8000-000000000044')
  then raise exception 'a refused request on an applied raw entry left an event'; end if;

  -- The request filed before the approval answers its resend, and its approval is refused.
  v_result := pg_temp.file_on_source('71500000-0000-4000-8000-000000000042', 'legacy_entry', v_entry, repeat('2', 64));
  if (v_result ->> 'replayed')::boolean is not true or (v_result ->> 'requestId')::uuid is distinct from v_earlier
  then raise exception 'a request filed before the approval no longer answers its resend'; end if;
  begin
    perform pg_temp.approve(v_earlier, '71500000-0000-4000-8000-000000000045');
    raise exception 'the same raw entry was applied twice';
  exception when others then
    if sqlerrm not like '%time_correction_source_already_applied%' then raise; end if;
  end;

  -- An application a later correction applied is superseded the same way.
  v_chained := (pg_temp.file_on_source('71500000-0000-4000-8000-000000000046', 'correction_application', v_application, repeat('4', 64)) ->> 'requestId')::uuid;
  v_chained_earlier := (pg_temp.file_on_source('71500000-0000-4000-8000-000000000047', 'correction_application', v_application, repeat('5', 64)) ->> 'requestId')::uuid;
  perform pg_temp.approve(v_chained, '71500000-0000-4000-8000-000000000048');
  if pg_temp.source_refusal('71500000-0000-4000-8000-000000000049', 'correction_application', v_application, repeat('6', 64))
    is distinct from 'time_correction_source_already_applied'
  then raise exception 'a new request on a superseded application was not refused'; end if;
  if exists (select 1 from public.time_correction_events where operation_id = '71500000-0000-4000-8000-000000000049')
  then raise exception 'a refused request on a superseded application left an event'; end if;
  v_result := pg_temp.file_on_source('71500000-0000-4000-8000-000000000047', 'correction_application', v_application, repeat('5', 64));
  if (v_result ->> 'replayed')::boolean is not true or (v_result ->> 'requestId')::uuid is distinct from v_chained_earlier
  then raise exception 'a request on the application filed before its successor no longer answers its resend'; end if;
end;
$$;
reset role;

rollback;
