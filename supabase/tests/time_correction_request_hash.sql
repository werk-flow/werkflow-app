-- A Zeitkorrektur's operation id answers only the content and the actor it
-- was first filed with: the same hash answers replayed, another hash, another
-- actor or another organization is refused with
-- time_correction_idempotency_conflict, and an operation filed without a hash
-- (before the hash, or by the deployed build's 12-argument call) still
-- answers replayed. Only the filing event answers a resend: an id another
-- correction call used is refused too. A new request with a fact in a closed
-- month is refused with period_closed.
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
  '71500000-0000-4000-8000-000000000001', 'C14HASH'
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

create function pg_temp.file_request(
  p_actor_id uuid,
  p_operation_id uuid,
  p_reason text,
  p_request_hash text,
  p_proposed_snapshot jsonb default '{"schemaVersion":1,"facts":[]}'::jsonb,
  p_before_snapshot jsonb default '{"schemaVersion":1,"facts":[]}'::jsonb,
  p_kind text default 'add'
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
    p_source_scope_key => repeat('a', 64),
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => p_before_snapshot,
    p_proposed_snapshot => p_proposed_snapshot,
    p_sources => '[]'::jsonb,
    p_request_hash => p_request_hash
  );
$$;

create function pg_temp.refused_as_conflict(
  p_actor_id uuid,
  p_operation_id uuid,
  p_request_hash text
) returns boolean language plpgsql as $$
begin
  perform pg_temp.file_request(p_actor_id, p_operation_id, 'Einstempeln vergessen', p_request_hash);
  return false;
exception when others then
  if sqlerrm <> 'time_correction_idempotency_conflict' then raise; end if;
  return true;
end;
$$;
-- New functions are closed by default (migration 20261015100100).
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;

do $$
declare
  v_employee constant uuid := '71500000-0000-4000-8000-000000000002';
  v_coworker constant uuid := '71500000-0000-4000-8000-000000000003';
  v_hashed constant uuid := '71500000-0000-4000-8000-000000000020';
  v_unhashed constant uuid := '71500000-0000-4000-8000-000000000021';
  v_first jsonb;
  v_result jsonb;
begin
  -- A first submission records its request and its hash.
  v_first := pg_temp.file_request(v_employee, v_hashed, 'Einstempeln vergessen', repeat('c', 64));
  if v_first ->> 'status' is distinct from 'submitted' or (v_first ->> 'replayed')::boolean then
    raise exception 'the first submission was not recorded';
  end if;

  -- The same operation id with the same hash is a resend: replayed, nothing new.
  v_result := pg_temp.file_request(v_employee, v_hashed, 'Einstempeln vergessen', repeat('c', 64));
  if (v_result ->> 'replayed')::boolean is not true
    or v_result ->> 'requestId' is distinct from v_first ->> 'requestId'
  then raise exception 'a resend with the same hash was not replayed'; end if;

  -- Other content under the same operation id is no resend.
  if not pg_temp.refused_as_conflict(v_employee, v_hashed, repeat('d', 64)) then
    raise exception 'another hash under a filed operation id was answered';
  end if;
  -- Another actor never learns the result of this person's operation.
  if not pg_temp.refused_as_conflict(v_coworker, v_hashed, repeat('c', 64)) then
    raise exception 'another actor under a filed operation id was answered';
  end if;
  if (select count(*) from public.time_correction_requests
      where organization_id = '71500000-0000-4000-8000-000000000010') <> 1
  then raise exception 'a refused resend recorded a request'; end if;

  -- The deployed build's 12-argument call still files a request, without a hash.
  v_first := public.create_time_correction_request(
    p_organization_id => '71500000-0000-4000-8000-000000000010',
    p_subject_employee_record_id => (
      select id from public.employee_records
      where organization_id = '71500000-0000-4000-8000-000000000010' and user_id = v_employee
    ),
    p_actor_id => v_employee,
    p_operation_id => v_unhashed,
    p_kind => 'add',
    p_reason => 'Ausstempeln vergessen',
    p_source_scope_key => repeat('e', 64),
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => '{"schemaVersion":1,"facts":[]}'::jsonb,
    p_proposed_snapshot => '{"schemaVersion":1,"facts":[]}'::jsonb,
    p_sources => '[]'::jsonb,
    p_responsibility_snapshot => '{}'::jsonb
  );
  if v_first ->> 'status' is distinct from 'submitted' then
    raise exception 'the 12-argument call filed no request';
  end if;

  -- An operation filed without a hash, as every one before the hash, answers
  -- replayed to a resend with a hash and to one without.
  v_result := pg_temp.file_request(v_employee, v_unhashed, 'Ausstempeln vergessen', repeat('f', 64));
  if (v_result ->> 'replayed')::boolean is not true
    or v_result ->> 'requestId' is distinct from v_first ->> 'requestId'
  then raise exception 'an operation without a hash was not replayed'; end if;
  v_result := pg_temp.file_request(v_employee, v_unhashed, 'Ausstempeln vergessen', null);
  if (v_result ->> 'replayed')::boolean is not true then
    raise exception 'a resend without a hash was not replayed';
  end if;
  -- Its actor rule still holds.
  if not pg_temp.refused_as_conflict(v_coworker, v_unhashed, null) then
    raise exception 'another actor under an operation without a hash was answered';
  end if;

  -- A malformed hash is refused before anything is read.
  begin
    perform pg_temp.file_request(v_employee, '71500000-0000-4000-8000-000000000022', 'Einstempeln vergessen', 'kein-hash');
    raise exception 'a malformed hash was accepted';
  exception when others then
    if sqlerrm <> 'time_correction_invalid_input' then raise; end if;
  end;

  -- 23:30 in Berlin on the last day of the closed September: refused, nothing filed.
  begin
    perform pg_temp.file_request(
      v_employee, '71500000-0000-4000-8000-000000000023', 'Einstempeln vergessen', repeat('c', 64),
      '{"schemaVersion":1,"facts":[{"timestamp":"2026-09-30T21:30:00Z"}]}'::jsonb
    );
    raise exception 'a proposal in a closed month was filed';
  exception when others then
    if sqlerrm <> 'period_closed' then raise; end if;
  end;
  if exists (select 1 from public.time_correction_events
      where operation_id = '71500000-0000-4000-8000-000000000023')
  then raise exception 'a refused proposal in a closed month left an event'; end if;
  -- A deletion proposes nothing; its recorded fact in the closed month is refused too.
  begin
    perform pg_temp.file_request(
      v_employee, '71500000-0000-4000-8000-000000000025', 'Doppelt gebucht', repeat('c', 64),
      '{"schemaVersion":1,"facts":[]}'::jsonb,
      '{"schemaVersion":1,"facts":[{"timestamp":"2026-09-15T06:00:00Z"}]}'::jsonb,
      'delete'
    );
    raise exception 'a deletion in a closed month was filed';
  exception when others then
    if sqlerrm <> 'period_closed' then raise; end if;
  end;

  -- A withdrawal's operation id is no filing to replay, even for its own actor.
  perform public.withdraw_time_correction(
    (v_first ->> 'requestId')::uuid, v_employee, '71500000-0000-4000-8000-000000000024'
  );
  if not pg_temp.refused_as_conflict(v_employee, '71500000-0000-4000-8000-000000000024', repeat('c', 64)) then
    raise exception 'a withdrawal''s operation id was answered as a filing';
  end if;
end;
$$;

reset role;

-- The hashes are read here as the test owner: the service role has no access to them.
do $$
begin
  if (select request_hash from app_private.time_correction_request_hashes
      where operation_id = '71500000-0000-4000-8000-000000000020') is distinct from repeat('c', 64)
  then raise exception 'the first submission kept no hash'; end if;
  if exists (select 1 from app_private.time_correction_request_hashes
      where operation_id = '71500000-0000-4000-8000-000000000021')
  then raise exception 'a call without a hash stored one'; end if;
end;
$$;

-- Only the service role executes the wrapper, and nobody reads the hashes directly.
do $$
begin
  if has_function_privilege('anon',
      'public.create_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text)',
      'execute')
    or has_function_privilege('authenticated',
      'public.create_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text)',
      'execute')
    or not has_function_privilege('service_role',
      'public.create_time_correction_request(uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text)',
      'execute')
  then raise exception 'the correction request wrapper has the wrong grants'; end if;
  if has_table_privilege('authenticated', 'app_private.time_correction_request_hashes', 'select')
    or has_table_privilege('service_role', 'app_private.time_correction_request_hashes', 'select')
  then raise exception 'the request hashes are readable outside the wrapper'; end if;
end;
$$;

rollback;
