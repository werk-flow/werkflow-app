begin;

create function pg_temp.timeline_fence() returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '22000000-0000-0000-0000-000000000010'), 0));
$$;
-- New functions are closed by default (migration 20261015100100).
grant execute on all functions in schema pg_temp to service_role, authenticated;


insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
(
  '22000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'p1-22-admin@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Admin","last_name":"P122"}'::jsonb, now(), now()
),
(
  '22000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'p1-22-buero@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Buero","last_name":"P122"}'::jsonb, now(), now()
),
(
  '22000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'p1-22-employee@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Employee","last_name":"P122"}'::jsonb, now(), now()
),
(
  '22000000-0000-0000-0000-000000000004',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'p1-22-outsider@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Outside","last_name":"P122"}'::jsonb, now(), now()
);

insert into public.organizations (id, name, admin_id, unique_code)
values (
  '22000000-0000-0000-0000-000000000010', 'P1-22 SQL',
  '22000000-0000-0000-0000-000000000001', 'P122SQL'
);
insert into public.organization_members (organization_id, user_id, role)
values
(
  '22000000-0000-0000-0000-000000000010',
  '22000000-0000-0000-0000-000000000002', 'buero'
),
(
  '22000000-0000-0000-0000-000000000010',
  '22000000-0000-0000-0000-000000000003', 'employee'
);

insert into public.time_entries (
  id, user_id, organization_id, entry_type, timestamp, is_manual, status
) values (
  '22000000-0000-0000-0000-000000000020',
  '22000000-0000-0000-0000-000000000003',
  '22000000-0000-0000-0000-000000000010',
  'clock_in', '2026-09-01T06:00:00Z', true, 'approved'
);

set local role service_role;

do $$
declare
  v_employee_record_id uuid;
  v_admin_employee_record_id uuid;
  v_source_version text;
  v_request_id uuid;
  v_request_two_id uuid;
  v_request_three_id uuid;
  v_direct_request_id uuid;
  v_result jsonb;
  v_before jsonb := '{"schemaVersion":1,"facts":[{"kind":"legacy_transition","timestamp":"2026-09-01T06:00:00Z"}]}'::jsonb;
  v_proposed jsonb := '{"schemaVersion":1,"facts":[]}'::jsonb;
begin
  select id into v_employee_record_id from public.employee_records
  where organization_id = '22000000-0000-0000-0000-000000000010'
    and user_id = '22000000-0000-0000-0000-000000000003';
  select id into v_admin_employee_record_id from public.employee_records
  where organization_id = '22000000-0000-0000-0000-000000000010'
    and user_id = '22000000-0000-0000-0000-000000000001';
  perform set_config('TimeZone', 'UTC', true);
  select updated_at::text into v_source_version from public.time_entries
  where id = '22000000-0000-0000-0000-000000000020';
  perform set_config('TimeZone', 'Europe/Berlin', true);

  v_result := public.create_time_correction_request(
    p_organization_id => '22000000-0000-0000-0000-000000000010',
    p_subject_employee_record_id => v_employee_record_id,
    p_actor_id => '22000000-0000-0000-0000-000000000003',
    p_operation_id => '22000000-0000-0000-0000-000000000030',
    p_kind => 'delete', p_reason => 'Doppelter Eintrag',
    p_source_scope_key => repeat('a', 64),
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => v_before, p_proposed_snapshot => v_proposed,
    p_sources => jsonb_build_array(jsonb_build_object(
      'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
      'version', v_source_version
    ))
  ,
    p_responsibility_snapshot => pg_temp.timeline_fence()
  );
  v_request_id := (v_result->>'requestId')::uuid;
  if v_result->>'status' is distinct from 'submitted' then
    raise exception 'employee correction was not submitted';
  end if;
  if (select status from public.time_entries where id = '22000000-0000-0000-0000-000000000020') is distinct from 'approved'
  then raise exception 'pending proposal mutated its source'; end if;
  if exists (select 1 from public.time_correction_applications where request_id = v_request_id)
  then raise exception 'a submitted proposal created an application before any decision'; end if;

  v_result := public.create_time_correction_request(
    p_organization_id => '22000000-0000-0000-0000-000000000010',
    p_subject_employee_record_id => v_employee_record_id,
    p_actor_id => '22000000-0000-0000-0000-000000000003',
    p_operation_id => '22000000-0000-0000-0000-000000000030',
    p_kind => 'delete', p_reason => 'Doppelter Eintrag',
    p_source_scope_key => repeat('a', 64),
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => v_before, p_proposed_snapshot => v_proposed,
    p_sources => jsonb_build_array(jsonb_build_object(
      'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
      'version', v_source_version
    ))
  ,
    p_responsibility_snapshot => pg_temp.timeline_fence()
  );
  if (v_result->>'replayed')::boolean is not true
    or (v_result->>'requestId')::uuid is distinct from v_request_id
  then raise exception 'submission replay failed'; end if;

  begin
    perform public.decide_time_correction(
      v_request_id, '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000031', 1, 'approve', null, ('{}')::jsonb || pg_temp.timeline_fence()
  );
    raise exception 'self approval was accepted';
  exception when others then
    if sqlerrm not like '%time_correction_self_approval_forbidden%' then raise; end if;
  end;

  perform public.decide_time_correction(
    v_request_id, '22000000-0000-0000-0000-000000000001',
    '22000000-0000-0000-0000-000000000032', 1, 'clarify',
    'Bitte den Grund genauer beschreiben.', ('{}')::jsonb || pg_temp.timeline_fence()
  );
  if (select count(*) from public.time_correction_request_revisions where request_id = v_request_id) <> 1
  then raise exception 'clarification changed immutable revision'; end if;
  if (select status from public.time_correction_requests where id = v_request_id) is distinct from 'clarification_required'
  then raise exception 'clarification did not return the request to its requester'; end if;

  v_result := public.revise_time_correction_request(
    v_request_id, '22000000-0000-0000-0000-000000000003',
    '22000000-0000-0000-0000-000000000033', 1,
    'Eintrag wurde versehentlich doppelt erfasst.', repeat('a', 64), repeat('b', 64),
    v_before, v_proposed, jsonb_build_array(jsonb_build_object(
      'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
      'version', v_source_version
    ))
  );
  if (v_result->>'revision')::bigint is distinct from 2
    or (select count(*) from public.time_correction_request_revisions where request_id = v_request_id) <> 2
  then raise exception 'clarification revision was not appended'; end if;
  -- A colleague who knows the operation id learns nothing; the author's own repeat gets its first answer.
  begin
    perform public.revise_time_correction_request(
      v_request_id, '22000000-0000-0000-0000-000000000002',
      '22000000-0000-0000-0000-000000000033', 1,
      'Eintrag wurde versehentlich doppelt erfasst.', repeat('a', 64), repeat('b', 64),
      v_before, v_proposed, jsonb_build_array(jsonb_build_object(
        'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
        'version', v_source_version
      ))
    );
    raise exception 'a colleague was answered with the resubmission of another person';
  exception when others then
    if sqlerrm not like '%time_correction_not_requester%' then raise; end if;
  end;
  v_result := public.revise_time_correction_request(
    v_request_id, '22000000-0000-0000-0000-000000000003',
    '22000000-0000-0000-0000-000000000033', 1,
    'Eintrag wurde versehentlich doppelt erfasst.', repeat('a', 64), repeat('b', 64),
    v_before, v_proposed, jsonb_build_array(jsonb_build_object(
      'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
      'version', v_source_version
    ))
  );
  if (v_result->>'replayed')::boolean is not true
    or (v_result->>'requestId')::uuid is distinct from v_request_id
    or v_result->>'status' is distinct from 'submitted'
    or (v_result->>'revision')::bigint is distinct from 2
    or (select count(*) from public.time_correction_request_revisions where request_id = v_request_id) <> 2
    or (select count(*) from public.time_correction_events
      where request_id = v_request_id and event_type = 'resubmitted') <> 1
  then raise exception 'the author did not get the first answer of the resubmission again'; end if;
  begin
    perform public.withdraw_time_correction(
      v_request_id, '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000033'
    );
    raise exception 'a resubmission was answered as a withdrawal';
  exception when others then
    if sqlerrm not like '%time_correction_idempotency_conflict%' then raise; end if;
  end;
  if (
    select reason from public.time_correction_request_revisions
    where request_id = v_request_id and revision = 1
  ) is distinct from 'Doppelter Eintrag'
  then raise exception 'the answer rewrote the original revision'; end if;
  if (select status from public.time_correction_requests where id = v_request_id) is distinct from 'submitted'
    or not exists (
      select 1 from public.time_correction_events
      where request_id = v_request_id and revision = 1 and event_type = 'submitted'
    ) or not exists (
      select 1 from public.time_correction_events
      where request_id = v_request_id and revision = 1 and event_type = 'clarification_requested'
        and comment = 'Bitte den Grund genauer beschreiben.'
    ) or not exists (
      select 1 from public.time_correction_events
      where request_id = v_request_id and revision = 2 and event_type = 'resubmitted'
        and actor_id = '22000000-0000-0000-0000-000000000003'
    ) or exists (
      select 1 from public.time_correction_applications where request_id = v_request_id
    )
  then raise exception 'the clarification round trip lost an event or applied the proposal'; end if;

  perform public.decide_time_correction(
    v_request_id, '22000000-0000-0000-0000-000000000001',
    '22000000-0000-0000-0000-000000000034', 2, 'approve', null, ('{"mode":"role_default","role":"admin"}')::jsonb || pg_temp.timeline_fence()
  );
  if (
    select count(*) from public.time_correction_applications where request_id = v_request_id
  ) <> 1 then raise exception 'approved snapshot was not applied exactly once'; end if;
  if not exists (
    select 1 from public.time_entries
    where id = '22000000-0000-0000-0000-000000000020'
      and timestamp = '2026-09-01T06:00:00Z' and status = 'approved'
  ) then raise exception 'applying a correction rewrote its original source entry'; end if;

  -- The source's time is the applied correction's now: a new request on the
  -- raw source is refused at filing, as its approval would be, and nothing is filed.
  begin
    perform public.create_time_correction_request(
      p_organization_id => '22000000-0000-0000-0000-000000000010',
      p_subject_employee_record_id => v_employee_record_id,
      p_actor_id => '22000000-0000-0000-0000-000000000003',
      p_operation_id => '22000000-0000-0000-0000-000000000046',
      p_kind => 'delete', p_reason => 'Dieselbe Quelle erneut',
      p_source_scope_key => repeat('a', 63) || '1',
      p_source_fingerprint => repeat('b', 63) || '1',
      p_before_snapshot => v_before, p_proposed_snapshot => v_proposed,
      p_sources => jsonb_build_array(jsonb_build_object(
        'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
        'version', v_source_version
      )),
      p_responsibility_snapshot => pg_temp.timeline_fence()
    );
    raise exception 'a request on an applied source was filed';
  exception when others then
    if sqlerrm not like '%time_correction_source_already_applied%' then raise; end if;
  end;
  if exists (
    select 1 from public.time_correction_events
    where operation_id = '22000000-0000-0000-0000-000000000046'
  ) then raise exception 'a refused request on an applied source left an event'; end if;

  begin
    update public.time_correction_events set comment = 'changed'
    where request_id = v_request_id;
    raise exception 'history update was accepted';
  exception when others then
    if sqlerrm not like '%time_correction_history_immutable%' then raise; end if;
  end;

  v_result := public.create_time_correction_request(
    '22000000-0000-0000-0000-000000000010', v_employee_record_id,
    '22000000-0000-0000-0000-000000000002',
    '22000000-0000-0000-0000-000000000035', 'add', 'Nachtrag durch Büro',
    repeat('c', 64), repeat('d', 64),
    '{"schemaVersion":1,"facts":[]}',
    jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
      jsonb_build_object(
        'factId', 'direct', 'employeeRecordId', v_employee_record_id,
        'userId', '22000000-0000-0000-0000-000000000003',
        'entryType', 'clock_in', 'timestamp', '2026-09-01T14:00:00Z',
        'jobId', null, 'activityKind', null, 'isManual', true
      )
    )),
    '[]', ('{"mode":"role_default","role":"buero"}')::jsonb || pg_temp.timeline_fence()
  );
  v_direct_request_id := (v_result->>'requestId')::uuid;
  if v_result->>'status' is distinct from 'approved' or not exists (
    select 1 from public.time_correction_applications where request_id = v_direct_request_id
  ) then raise exception 'authorized correction for another subject was not atomic'; end if;

  begin
    perform public.create_time_correction_request(
      '22000000-0000-0000-0000-000000000010', v_employee_record_id,
      '22000000-0000-0000-0000-000000000002',
      '22000000-0000-0000-0000-000000000042', 'add', 'Unzulässige Umbuchung',
      repeat('5', 64), repeat('6', 64),
      '{"schemaVersion":1,"facts":[]}',
      jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
        jsonb_build_object(
          'factId', 'target', 'employeeRecordId', v_admin_employee_record_id,
          'userId', '22000000-0000-0000-0000-000000000001',
          'entryType', 'clock_in', 'timestamp', '2026-09-01T15:00:00Z',
          'jobId', null, 'activityKind', null, 'isManual', true
        )
      )), '[]', ('{"mode":"role_default","role":"buero"}')::jsonb || pg_temp.timeline_fence()
  );
    raise exception 'out-of-scope reassignment was accepted';
  exception when others then
    if sqlerrm not like '%time_correction_reassignment_not_responsible%' then raise; end if;
  end;

  v_result := public.create_time_correction_request(
    '22000000-0000-0000-0000-000000000010', v_employee_record_id,
    '22000000-0000-0000-0000-000000000003',
    '22000000-0000-0000-0000-000000000036', 'add', 'Erster Nachtrag',
    repeat('e', 64), repeat('f', 64),
    '{"schemaVersion":1,"facts":[]}', '{"schemaVersion":1,"facts":[]}',
    '[]', ('{}')::jsonb || pg_temp.timeline_fence()
  );
  v_request_two_id := (v_result->>'requestId')::uuid;
  v_result := public.create_time_correction_request(
    '22000000-0000-0000-0000-000000000010', v_employee_record_id,
    '22000000-0000-0000-0000-000000000003',
    '22000000-0000-0000-0000-000000000037', 'add', 'Zweiter Nachtrag',
    repeat('1', 64), repeat('2', 64),
    '{"schemaVersion":1,"facts":[]}', '{"schemaVersion":1,"facts":[]}',
    '[]', ('{}')::jsonb || pg_temp.timeline_fence()
  );
  v_request_three_id := (v_result->>'requestId')::uuid;
  begin
    perform public.create_time_correction_request(
      '22000000-0000-0000-0000-000000000010', v_employee_record_id,
      '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000045', 'add', 'Null-Quelle',
      repeat('9', 64), repeat('0', 64),
      '{"schemaVersion":1,"facts":[]}', '{"schemaVersion":1,"facts":[]}',
      null, ('{}')::jsonb || pg_temp.timeline_fence()
  );
    raise exception 'null source array was accepted';
  exception when others then
    if sqlerrm not like '%time_correction_invalid_input%' then raise; end if;
  end;
  begin
    insert into public.time_correction_applications (
      organization_id, request_id, revision, applied_by, operation_id,
      source_fingerprint, before_snapshot, applied_snapshot,
      responsibility_snapshot
    ) values (
      '22000000-0000-0000-0000-000000000010', v_request_three_id, 1,
      '22000000-0000-0000-0000-000000000001',
      '22000000-0000-0000-0000-000000000043', repeat('7', 64),
      '{"schemaVersion":1,"facts":[]}',
      jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
        jsonb_build_object(
          'factId', 'missing-user', 'employeeRecordId', v_employee_record_id,
          'userId', null, 'entryType', 'clock_in',
          'timestamp', '2026-09-01T16:00:00Z', 'jobId', null,
          'activityKind', null, 'isManual', true
        )
      )), pg_temp.timeline_fence()
    );
    raise exception 'application with a missing target user was accepted';
  exception when others then
    if sqlerrm not like '%time_correction_target_invalid%' then raise; end if;
  end;
  begin
    insert into public.time_correction_applications (
      organization_id, request_id, revision, applied_by, operation_id,
      source_fingerprint, before_snapshot, applied_snapshot,
      responsibility_snapshot
    ) values (
      '22000000-0000-0000-0000-000000000010', v_request_two_id, 1,
      '22000000-0000-0000-0000-000000000001',
      '22000000-0000-0000-0000-000000000044', repeat('8', 64),
      '{"schemaVersion":1,"facts":[]}',
      '{"schemaVersion":1,"facts":{}}', pg_temp.timeline_fence()
    );
    raise exception 'application with non-array facts was accepted';
  -- P1-23's period guard rejects malformed snapshots before target validation.
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'invalid_correction_snapshot' then raise; end if;
  end;
  if exists (
    select 1 from public.time_correction_applications
    where operation_id = '22000000-0000-0000-0000-000000000044'
  ) then raise exception 'rejected malformed snapshot left an application'; end if;
  begin
    perform public.decide_time_correction_batch(
      array[v_request_two_id, v_request_three_id],
      '22000000-0000-0000-0000-000000000001',
      array[
        '22000000-0000-0000-0000-000000000038'::uuid,
        '22000000-0000-0000-0000-000000000039'::uuid
      ], array[1::bigint, 9::bigint], 'approve', null, ('{}')::jsonb || pg_temp.timeline_fence()
  );
    raise exception 'stale batch was accepted';
  exception when others then
    if sqlerrm not like '%time_correction_stale_revision%' then raise; end if;
  end;
  if exists (
    select 1 from public.time_correction_requests
    where id in (v_request_two_id, v_request_three_id) and status <> 'submitted'
  ) then raise exception 'failed batch was partially applied'; end if;

  perform public.withdraw_time_correction(
    v_request_two_id, '22000000-0000-0000-0000-000000000003',
    '22000000-0000-0000-0000-000000000040'
  );
  v_result := public.withdraw_time_correction(
    v_request_two_id, '22000000-0000-0000-0000-000000000003',
    '22000000-0000-0000-0000-000000000040'
  );
  if (v_result->>'replayed')::boolean is not true
    or (v_result->>'requestId')::uuid is distinct from v_request_two_id
    or v_result->>'status' is distinct from 'withdrawn'
  then raise exception 'withdrawal replay failed'; end if;
  begin
    perform public.withdraw_time_correction(
      v_request_two_id, '22000000-0000-0000-0000-000000000002',
      '22000000-0000-0000-0000-000000000040'
    );
    raise exception 'a colleague was answered with the withdrawal of another person';
  exception when others then
    if sqlerrm not like '%time_correction_not_requester%' then raise; end if;
  end;
  begin
    perform public.revise_time_correction_request(
      v_request_two_id, '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000040', 1,
      'Eintrag wurde versehentlich doppelt erfasst.', repeat('a', 64), repeat('b', 64),
      v_before, v_proposed, jsonb_build_array(jsonb_build_object(
        'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
        'version', v_source_version
      ))
    );
    raise exception 'a withdrawal was answered as a resubmission';
  exception when others then
    if sqlerrm not like '%time_correction_idempotency_conflict%' then raise; end if;
  end;
  begin
    perform public.withdraw_time_correction(
      v_request_three_id, '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000040'
    );
    raise exception 'withdrawal operation was replayed across requests';
  exception when others then
    if sqlerrm not like '%time_correction_idempotency_conflict%' then raise; end if;
  end;
  if not exists (
    select 1 from public.time_correction_requests
    where id = v_request_two_id and status = 'withdrawn'
  ) then raise exception 'withdrawal deleted its request'; end if;

  -- A suspended author withdraws nothing and gets no earlier answer.
  insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
  values ('22000000-0000-0000-0000-000000000010', v_employee_record_id, 'suspended', now());
  begin
    perform public.withdraw_time_correction(
      v_request_three_id, '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000046'
    );
    raise exception 'a suspended author withdrew a request';
  exception when others then
    if sqlerrm not like '%time_correction_not_a_member%' then raise; end if;
  end;
  begin
    perform public.withdraw_time_correction(
      v_request_two_id, '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000040'
    );
    raise exception 'a suspended author was answered with their withdrawal';
  exception when others then
    if sqlerrm not like '%time_correction_not_a_member%' then raise; end if;
  end;
  begin
    perform public.revise_time_correction_request(
      v_request_id, '22000000-0000-0000-0000-000000000003',
      '22000000-0000-0000-0000-000000000033', 1,
      'Eintrag wurde versehentlich doppelt erfasst.', repeat('a', 64), repeat('b', 64),
      v_before, v_proposed, jsonb_build_array(jsonb_build_object(
        'kind', 'legacy_entry', 'id', '22000000-0000-0000-0000-000000000020',
        'version', v_source_version
      ))
    );
    raise exception 'a suspended author was answered with their resubmission';
  exception when others then
    if sqlerrm not like '%time_correction_not_a_member%' then raise; end if;
  end;
  delete from public.personnel_access_lifecycles where employee_record_id = v_employee_record_id;

  begin
    perform public.create_time_correction_request(
      '22000000-0000-0000-0000-000000000010', v_employee_record_id,
      '22000000-0000-0000-0000-000000000004',
      '22000000-0000-0000-0000-000000000041', 'add', 'Fremder Nachtrag',
      repeat('3', 64), repeat('4', 64),
      '{"schemaVersion":1,"facts":[]}', '{"schemaVersion":1,"facts":[]}',
      '[]', ('{}')::jsonb || pg_temp.timeline_fence()
  );
    raise exception 'non-member request was accepted';
  exception when others then
    if sqlerrm not like '%time_correction_not_a_member%' then raise; end if;
  end;
end;
$$;

-- A repeated decision answers only its approver, while they may still approve, and only
-- for the same request, revision and decision (werk-flow/werkflow-planning#1518). The
-- single and the batch function get the same calls.
create function pg_temp.decision_answer(
  p_batch boolean, p_request uuid, p_actor uuid, p_operation uuid, p_revision bigint, p_decision text
) returns text language plpgsql as $$
declare
  v_result jsonb;
begin
  if p_batch then
    v_result := public.decide_time_correction_batch(
      array[p_request], p_actor, array[p_operation], array[p_revision], p_decision, 'Bitte prüfen',
      pg_temp.timeline_fence()
    )->'results'->0;
  else
    v_result := public.decide_time_correction(
      p_request, p_actor, p_operation, p_revision, p_decision, 'Bitte prüfen', pg_temp.timeline_fence()
    );
  end if;
  if (v_result->>'requestId')::uuid is distinct from p_request then return 'answered another request'; end if;
  return (v_result->>'status') || case when (v_result->>'replayed')::boolean then ' again' else '' end;
exception when raise_exception then
  return sqlerrm;
end;
$$;
grant execute on all functions in schema pg_temp to service_role;

do $$
declare
  v_admin constant uuid := '22000000-0000-0000-0000-000000000001';
  v_buero constant uuid := '22000000-0000-0000-0000-000000000002';
  v_employee constant uuid := '22000000-0000-0000-0000-000000000003';
  v_outsider constant uuid := '22000000-0000-0000-0000-000000000004';
  v_organization constant uuid := '22000000-0000-0000-0000-000000000010';
  v_employee_record uuid;
  v_buero_record uuid;
  v_batch boolean;
  v_kind text;
  v_decision text;
  v_status text;
  v_requests uuid[];
  v_request uuid;
  v_operation uuid;
  v_withdrawal uuid;
  v_answer text;
  v_case record;
begin
  select id into v_employee_record from public.employee_records
  where organization_id = v_organization and user_id = v_employee;
  select id into v_buero_record from public.employee_records
  where organization_id = v_organization and user_id = v_buero;

  foreach v_batch in array array[false, true] loop
    v_kind := case when v_batch then 'batch' else 'single' end;
    v_requests := '{}';
    for v_index in 1..4 loop
      v_requests := v_requests || (public.create_time_correction_request(
        v_organization, v_employee_record, v_employee, gen_random_uuid(), 'add', 'Wiederholte Entscheidung',
        repeat(md5(v_kind || v_index), 2), repeat('f', 64),
        '{"schemaVersion":1,"facts":[]}', '{"schemaVersion":1,"facts":[]}', '[]', pg_temp.timeline_fence()
      )->>'requestId')::uuid;
    end loop;

    for v_case in
      select * from (values
        (1, 'approve', 'approved', 'reject'),
        (2, 'reject', 'rejected', 'clarify'),
        (3, 'clarify', 'clarification_required', 'approve')
      ) as decided(index, decision, status, other)
    loop
      v_request := v_requests[v_case.index];
      v_operation := gen_random_uuid();
      v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, v_operation, 1, v_case.decision);
      if v_answer is distinct from v_case.status
      then raise exception '% %: the first decision failed: %', v_kind, v_case.decision, v_answer; end if;

      v_answer := pg_temp.decision_answer(v_batch, v_request, v_outsider, v_operation, 1, v_case.decision);
      if v_answer is distinct from 'time_correction_not_responsible'
      then raise exception '% %: an outsider was answered with the decision of another person: %', v_kind, v_case.decision, v_answer; end if;
      v_answer := pg_temp.decision_answer(v_batch, v_request, v_employee, v_operation, 1, v_case.decision);
      if v_answer is distinct from 'time_correction_self_approval_forbidden'
      then raise exception '% %: the subject was answered with the decision of another person: %', v_kind, v_case.decision, v_answer; end if;
      v_answer := pg_temp.decision_answer(v_batch, v_request, v_admin, v_operation, 1, v_case.decision);
      if v_answer is distinct from 'time_correction_idempotency_conflict'
      then raise exception '% %: another approver was answered with the decision of a colleague: %', v_kind, v_case.decision, v_answer; end if;
      v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, v_operation, 1, v_case.other);
      if v_answer is distinct from 'time_correction_idempotency_conflict'
      then raise exception '% %: a different decision was answered with the first one: %', v_kind, v_case.decision, v_answer; end if;
      v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, v_operation, 2, v_case.decision);
      if v_answer is distinct from 'time_correction_idempotency_conflict'
      then raise exception '% %: a different revision was answered with the first one: %', v_kind, v_case.decision, v_answer; end if;

      insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
      values (v_organization, v_buero_record, 'suspended', now());
      v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, v_operation, 1, v_case.decision);
      if v_answer is distinct from 'time_correction_not_responsible'
      then raise exception '% %: a suspended approver was answered with their decision: %', v_kind, v_case.decision, v_answer; end if;
      delete from public.personnel_access_lifecycles where employee_record_id = v_buero_record;

      v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, v_operation, 1, v_case.decision);
      if v_answer is distinct from v_case.status || ' again'
      then raise exception '% %: the approver did not get the first answer again: %', v_kind, v_case.decision, v_answer; end if;
      if (select status::text from public.time_correction_requests where id = v_request) is distinct from v_case.status
        or (select count(*) from public.time_correction_events where request_id = v_request) is distinct from 2
        or (select count(*) from public.time_correction_applications where request_id = v_request)
          is distinct from (case when v_case.decision = 'approve' then 1 else 0 end)::bigint
      then raise exception '% %: a repeated decision was recorded again', v_kind, v_case.decision; end if;
    end loop;

    v_request := v_requests[4];
    -- The id of the clarification above: only the request differs from that call.
    v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, v_operation, 1, 'clarify');
    if v_answer is distinct from 'time_correction_idempotency_conflict'
    then raise exception '%: the decision on another request was answered: %', v_kind, v_answer; end if;
    v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, gen_random_uuid(), 1, null);
    if v_answer is distinct from 'time_correction_invalid_input'
    then raise exception '%: a missing decision was accepted: %', v_kind, v_answer; end if;

    v_withdrawal := gen_random_uuid();
    perform public.withdraw_time_correction(v_request, v_employee, v_withdrawal);
    foreach v_decision in array array['approve', 'reject', 'clarify'] loop
      v_answer := pg_temp.decision_answer(v_batch, v_request, v_buero, v_withdrawal, 1, v_decision);
      if v_answer is distinct from 'time_correction_idempotency_conflict'
      then raise exception '% %: a withdrawal was answered as a decision: %', v_kind, v_decision, v_answer; end if;
    end loop;
    select status::text into v_status from public.time_correction_requests where id = v_request;
    if v_status is distinct from 'withdrawn'
    then raise exception '%: a refused decision changed the withdrawn request to %', v_kind, v_status; end if;
  end loop;
end;
$$;

do $$
begin
  if has_function_privilege(
    'authenticated',
    'public.create_time_correction_request(uuid,uuid,uuid,uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,jsonb)',
    'EXECUTE'
  ) then raise exception 'authenticated can execute create RPC'; end if;
  if not has_function_privilege(
    'service_role',
    'public.decide_time_correction(uuid,uuid,uuid,bigint,text,text,jsonb)',
    'EXECUTE'
  ) then raise exception 'service role cannot execute decision RPC'; end if;
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'time_correction_request_revisions'
  ) then raise exception 'immutable revision table was published'; end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'time_correction_requests'
  ) then raise exception 'request root was not published'; end if;
end;
$$;

-- The server validates a composed timeline before calling the write RPC. A raw
-- write between validation and approval must invalidate that result, including
-- when a preceding batch already established a transaction-local fence.
do $$
declare
  v_employee uuid;
  v_requests uuid[] := '{}';
  v_result jsonb;
  v_fence jsonb;
  v_snapshot jsonb;
  v_index integer;
begin
  select id into v_employee from public.employee_records
  where organization_id = '22000000-0000-0000-0000-000000000010'
    and user_id = '22000000-0000-0000-0000-000000000003';
  v_snapshot := jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
    jsonb_build_object('factId', 'start', 'employeeRecordId', v_employee,
      'userId', '22000000-0000-0000-0000-000000000003', 'entryType', 'clock_in',
      'timestamp', '2026-08-10T20:00:00Z', 'jobId', null, 'activityKind', 'work', 'isManual', true),
    jsonb_build_object('factId', 'end', 'employeeRecordId', v_employee,
      'userId', '22000000-0000-0000-0000-000000000003', 'entryType', 'clock_out',
      'timestamp', '2026-08-11T04:00:00Z', 'jobId', null, 'activityKind', 'work', 'isManual', true)
  ));
  for v_index in 1..3 loop
    v_result := public.create_time_correction_request(
      '22000000-0000-0000-0000-000000000010', v_employee,
      '22000000-0000-0000-0000-000000000003', gen_random_uuid(), 'add', 'SQL revision test',
      md5('fence-scope-' || v_index)::text || md5('fence-scope-' || v_index)::text,
      repeat('f', 64), '{"schemaVersion":1,"facts":[]}', v_snapshot, '[]', pg_temp.timeline_fence()
    );
    v_requests := array_append(v_requests, (v_result->>'requestId')::uuid);
  end loop;
  v_fence := pg_temp.timeline_fence();
  perform public.decide_time_correction_batch(v_requests[1:2],
    '22000000-0000-0000-0000-000000000001', array[gen_random_uuid(), gen_random_uuid()],
    array[1::bigint, 1::bigint], 'approve', null, v_fence);
  if (select count(*) from public.time_correction_applications where request_id = any(v_requests)) <> 2
  then raise exception 'one validated batch did not apply both requests'; end if;
  update public.time_entries set timestamp = timestamp
  where id = '22000000-0000-0000-0000-000000000020';
  begin
    perform public.decide_time_correction(v_requests[3],
      '22000000-0000-0000-0000-000000000001', gen_random_uuid(), 1, 'approve', null, v_fence);
    raise exception 'stale timeline revision was accepted';
  exception when others then
    if sqlerrm <> 'time_correction_timeline_changed' then raise; end if;
  end;
  if exists (select 1 from public.time_correction_applications where request_id = v_requests[3])
  then raise exception 'stale timeline rejection left an application'; end if;
  perform public.decide_time_correction(v_requests[3],
    '22000000-0000-0000-0000-000000000001', gen_random_uuid(), 1, 'approve', null, pg_temp.timeline_fence());
  if (select count(*) from public.read_time_correction_applications(
    '22000000-0000-0000-0000-000000000010', array['22000000-0000-0000-0000-000000000003'::uuid],
    '2026-08-10T23:00:00Z', '2026-08-11T01:00:00Z') where request_id = any(v_requests)) <> 3
  then raise exception 'window read lost overnight intervals with endpoints outside the window'; end if;
  if exists (select 1 from public.read_time_correction_applications(
    '22000000-0000-0000-0000-000000000010', array['22000000-0000-0000-0000-000000000004'::uuid]))
  then raise exception 'scoped projection included another employee'; end if;
  if has_table_privilege('authenticated', 'public.time_timeline_revisions', 'SELECT')
    or has_function_privilege('authenticated', 'public.read_time_correction_applications(uuid,uuid[],timestamptz,timestamptz)', 'EXECUTE')
  then raise exception 'private timeline context is client-readable'; end if;
end;
$$;

do $$
declare
  v_original_employee uuid;
  v_recipient_employee uuid;
  v_snapshot jsonb;
  v_request jsonb;
  v_application uuid;
  v_sources jsonb;
  v_signals_before jsonb;
  v_signals_after jsonb;
begin
  select id into v_original_employee from public.employee_records
  where organization_id = '22000000-0000-0000-0000-000000000010' and user_id = '22000000-0000-0000-0000-000000000003';
  select id into v_recipient_employee from public.employee_records
  where organization_id = '22000000-0000-0000-0000-000000000010' and user_id = '22000000-0000-0000-0000-000000000002';
  v_snapshot := jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(jsonb_build_object(
    'factId', 'reassigned', 'employeeRecordId', v_recipient_employee,
    'userId', '22000000-0000-0000-0000-000000000002', 'entryType', 'clock_in',
    'timestamp', '2026-08-12T06:00:00Z', 'jobId', null, 'activityKind', 'work', 'isManual', true)));
  -- Each login's signal row as a version: an update writes a new tuple, so its ctid moves even
  -- when updated_at keeps this transaction's now().
  select jsonb_object_agg(employee.id, signal.ctid::text) into v_signals_before
  from public.employee_records employee
  left join public.employment_target_signals signal on signal.employee_record_id = employee.id
  where employee.organization_id = '22000000-0000-0000-0000-000000000010' and employee.user_id is not null;
  v_request := public.create_time_correction_request(
    '22000000-0000-0000-0000-000000000010', v_original_employee,
    '22000000-0000-0000-0000-000000000001', gen_random_uuid(), 'add', 'Reassigned owner fixture',
    repeat('8', 64), repeat('9', 64), '{"schemaVersion":1,"facts":[]}', v_snapshot, '[]', pg_temp.timeline_fence());
  select id into v_application from public.time_correction_applications where request_id = (v_request->>'requestId')::uuid;
  if v_application is null then raise exception 'reassignment fixture was not applied'; end if;
  -- The recipient cannot read the request, so the approval signals them, and only them
  -- (werk-flow/werkflow-planning#610): the subject hears of the request itself.
  select jsonb_object_agg(employee.id, signal.ctid::text) into v_signals_after
  from public.employee_records employee
  left join public.employment_target_signals signal on signal.employee_record_id = employee.id
  where employee.organization_id = '22000000-0000-0000-0000-000000000010' and employee.user_id is not null;
  if v_signals_after->>v_recipient_employee::text is null
    or v_signals_after->>v_recipient_employee::text is not distinct from v_signals_before->>v_recipient_employee::text
  then raise exception 'the approval did not signal the person it moved time to'; end if;
  if (v_signals_after - v_recipient_employee::text) is distinct from (v_signals_before - v_recipient_employee::text)
  then raise exception 'the approval signalled someone it moved no time to: % before, % after',
    v_signals_before, v_signals_after; end if;
  -- The application wrote the recipient's span of the applied snapshot, and the empty original
  -- snapshot none.
  if (select array_agg(array[snapshot, user_id::text, span::text]) from public.time_correction_application_spans
      where application_id = v_application)
    is distinct from array[array['after', '22000000-0000-0000-0000-000000000002',
      tstzrange('2026-08-12T06:00:00Z', '2026-08-12T06:00:00Z', '[]')::text]]
  then raise exception 'the application did not write its spans'; end if;
  v_sources := jsonb_build_array(jsonb_build_object('kind', 'correction_application', 'id', v_application, 'version', repeat('9', 64)));
  v_request := public.create_time_correction_request(
    '22000000-0000-0000-0000-000000000010', v_recipient_employee,
    '22000000-0000-0000-0000-000000000002', gen_random_uuid(), 'edit', 'Recipient corrects own time',
    repeat('6', 64), repeat('5', 64), v_snapshot, v_snapshot, v_sources, pg_temp.timeline_fence());
  if v_request->>'status' is distinct from 'submitted' then raise exception 'recipient approved their own correction'; end if;
  if not exists (select 1 from public.read_time_correction_applications(
    '22000000-0000-0000-0000-000000000010', array['22000000-0000-0000-0000-000000000002'::uuid]) where id = v_application)
  then raise exception 'recipient projection omitted reassigned time'; end if;
  if not exists (select 1 from public.read_time_correction_applications(
    '22000000-0000-0000-0000-000000000010', array['22000000-0000-0000-0000-000000000002'::uuid],
    '2026-08-12T06:00:00Z', '2026-08-12T06:00:00Z') where id = v_application)
  then raise exception 'a window that ends at the fact''s instant omitted it'; end if;
end;
$$;

-- Every application of the file holds exactly the spans of its snapshots, so the indexed read finds
-- what a scan of the snapshots finds. Only the owner executes the private span function.
reset role;
do $$
begin
  if exists (
    (select application.id, spans.snapshot, spans.user_id, spans.span
      from public.time_correction_applications application
      cross join lateral app_private.time_correction_snapshot_spans(application.before_snapshot, application.applied_snapshot) spans
      where application.organization_id = '22000000-0000-0000-0000-000000000010'
    except
    select application_id, snapshot, user_id, span from public.time_correction_application_spans
      where organization_id = '22000000-0000-0000-0000-000000000010')
    union all
    (select application_id, snapshot, user_id, span from public.time_correction_application_spans
      where organization_id = '22000000-0000-0000-0000-000000000010'
    except
    select application.id, spans.snapshot, spans.user_id, spans.span
      from public.time_correction_applications application
      cross join lateral app_private.time_correction_snapshot_spans(application.before_snapshot, application.applied_snapshot) spans
      where application.organization_id = '22000000-0000-0000-0000-000000000010')
  ) then raise exception 'an application''s spans differ from its snapshots'; end if;
  -- The approved deletion names its legacy entry by time only, without a person: the organization's
  -- window still finds it, so the office's week hides the deleted entry.
  if not exists (select 1 from public.read_time_correction_applications(
      '22000000-0000-0000-0000-000000000010', null, '2026-09-01T00:00:00Z', '2026-09-01T23:59:59Z') application
    where application.before_snapshot @> '{"facts":[{"kind":"legacy_transition"}]}')
  then raise exception 'the organization''s window lost a fact without a person'; end if;
end;
$$;
set local role service_role;

-- Four eyes for a holder: the admin holds the time approval for everyone
-- else, yet their own correction stays a request that they cannot approve.
do $$
declare
  v_admin_record uuid;
  v_request_id uuid;
  v_result jsonb;
begin
  select id into v_admin_record from public.employee_records
  where organization_id = '22000000-0000-0000-0000-000000000010' and user_id = '22000000-0000-0000-0000-000000000001';
  v_result := public.create_time_correction_request(
    '22000000-0000-0000-0000-000000000010', v_admin_record,
    '22000000-0000-0000-0000-000000000001', gen_random_uuid(), 'add', 'Eigener Nachtrag',
    repeat('c', 63) || '1', repeat('d', 63) || '1',
    '{"schemaVersion":1,"facts":[]}', '{"schemaVersion":1,"facts":[]}',
    '[]', ('{"mode":"role_default","role":"admin"}')::jsonb || pg_temp.timeline_fence()
  );
  v_request_id := (v_result->>'requestId')::uuid;
  if v_result->>'status' is distinct from 'submitted' then raise exception 'a holder applied their own correction'; end if;
  begin
    perform public.decide_time_correction(
      v_request_id, '22000000-0000-0000-0000-000000000001', gen_random_uuid(), 1, 'approve', null,
      ('{"mode":"role_default","role":"admin"}')::jsonb || pg_temp.timeline_fence()
    );
    raise exception 'a holder approved their own correction';
  exception when others then
    if sqlerrm not like '%time_correction_self_approval_forbidden%' then raise; end if;
  end;
  if (select status from public.time_correction_requests where id = v_request_id) is distinct from 'submitted'
    or exists (select 1 from public.time_correction_applications where request_id = v_request_id)
  then raise exception 'a refused self approval changed the request'; end if;
end;
$$;

-- Build the historical snapshots directly, including ones no longer accepted at approval.
savepoint job_history;
reset role;
do $$
declare
  org uuid := '22000000-0000-0000-0000-000000000010';
  sender uuid := '22000000-0000-0000-0000-000000000003';
  recipient uuid := '22000000-0000-0000-0000-000000000002';
  job uuid := gen_random_uuid();
  legacy uuid := gen_random_uuid();
  segment uuid := gen_random_uuid();
  ids uuid[] := array(select gen_random_uuid() from generate_series(1,12));
  worker uuid;
  found_ids int[];
begin
  set local session_replication_role = replica;
  insert into public.time_entries(id,organization_id,user_id,job_id,entry_type,timestamp)
  values (legacy,org,sender,job,'break_end','2026-09-10 22:00Z');
  insert into public.time_segments(id,organization_id,session_id,employee_record_id,kind,allocation_kind,started_at,ended_at,start_source,end_source)
  select segment,org,gen_random_uuid(),id,'work','unallocated','2026-10-24 18:00Z','2026-10-26 00:00Z','employee','employee'
  from public.employee_records where organization_id=org and user_id=sender;
  -- 1 moves a live segment to the recipient and job. 2 and 3 touch its later days across the 25-hour Sunday.
  -- 4 moves out, 5 moves again and 6 deletes. 7 names 4 on a stale revision only.
  with facts(n,person,instant,target,side) as (values
    (1,sender,'2026-10-24 18:00Z',null::uuid,'before'), (1,recipient,'2026-10-24 20:00Z',job,'after'),
    (2,recipient,'2026-10-25 22:55Z',null,'after'), (3,recipient,'2026-10-25 23:20Z',null,'after'),
    (4,sender,'2026-08-01 08:00Z',job,'before'), (4,sender,'2026-08-03 08:00Z',null,'after'),
    (5,sender,'2026-08-05 08:00Z',null,'after'), (6,sender,'2026-08-05 08:00Z',null,'before'),
    (7,sender,'2026-08-20 08:00Z',null,'after'), (8,null,'2026-09-10 22:00Z',null,'before'),
    (9,sender,'2026-09-10 20:00Z',null,'after'), (10,sender,'2026-09-11 08:00Z',null,'after'),
    (11,recipient,'2026-07-01 08:00Z',job,'after'), (12,recipient,'2026-07-03 08:00Z',null,'before')
  ), snapshots as (
    select n, side, jsonb_build_object('facts',jsonb_build_array(jsonb_build_object('userId',person,
      'employeeRecordId',r.id,'timestamp',instant,'jobId',target,'entryType','clock_in'))) as body
    from facts left join public.employee_records r on r.organization_id=org and r.user_id=person
  )
  insert into public.time_correction_applications(id,organization_id,request_id,revision,applied_by,operation_id,
    source_fingerprint,before_snapshot,applied_snapshot,responsibility_snapshot)
  select ids[i],org,ids[i],2,sender,gen_random_uuid(),repeat('a',64),coalesce(b.body,'{}'),coalesce(a.body,'{}'),'{}'
  from generate_series(1,12) i left join snapshots b on b.n=i and b.side='before'
    left join snapshots a on a.n=i and a.side='after';
  insert into public.time_correction_application_spans(application_id,organization_id,snapshot,user_id,span)
  select a.id,org,s.* from public.time_correction_applications a
  cross join lateral app_private.time_correction_snapshot_spans(a.before_snapshot,a.applied_snapshot) s
  where a.organization_id=org and a.id=any(ids);
  insert into public.time_correction_request_sources(organization_id,request_id,revision,ordinal,source_kind,
    source_version,time_segment_id,time_entry_id,correction_application_id) values
    (org,ids[1],2,0,'canonical_segment','1',segment,null,null),
    (org,ids[5],2,0,'correction_application','1',null,null,ids[4]),
    (org,ids[6],2,0,'correction_application','1',null,null,ids[5]),
    (org,ids[7],1,0,'correction_application','1',null,null,ids[4]),
    (org,ids[8],2,0,'legacy_entry','1',null,legacy,null),
    (org,ids[11],2,0,'correction_application','1',null,null,ids[12]);
  set local session_replication_role = origin;
  set local role service_role;
  foreach worker in array array[null,sender,recipient] loop
    select array_agg(array_position(ids,id) order by array_position(ids,id)) into found_ids
    from public.read_job_time_correction_applications(org,array[job,job],
      case when worker is not null then array[worker] end,'epoch','2026-10-31');
    if found_ids is distinct from (case worker when sender then array[1,4,5,6,9] when recipient then array[1,2,3,11,12]
      else array[1,2,3,4,5,6,8,9,11,12] end)
    then raise exception 'wrong job correction ids for %: %', worker, found_ids; end if;
  end loop;
  if exists(select from public.read_job_time_correction_applications(gen_random_uuid(),array[job]))
  then raise exception 'job corrections crossed organizations'; end if;
end $$;
rollback to job_history;

-- P1-22-F44/F45: the requester reads their own corrections; a member of a
-- foreign organization reads no request, revision, source, event or application.
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"22000000-0000-0000-0000-000000000003","role":"authenticated"}',
  true
);
do $$
begin
  if not exists (
    select 1 from public.time_correction_requests
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) then raise exception 'requester cannot read their own corrections'; end if;
  begin
    perform public.read_job_time_correction_applications(gen_random_uuid(),array[gen_random_uuid()]);
    raise exception 'a client could execute the job correction read';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select set_config(
  'request.jwt.claims',
  '{"sub":"22000000-0000-0000-0000-000000000004","role":"authenticated"}',
  true
);
do $$
begin
  if exists (
    select 1 from public.time_correction_requests
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) or exists (
    select 1 from public.time_correction_request_revisions
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) or exists (
    select 1 from public.time_correction_request_sources
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) or exists (
    select 1 from public.time_correction_events
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) or exists (
    select 1 from public.time_correction_applications
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) then raise exception 'outsider read correction rows of another organization'; end if;
end;
$$;
set local role service_role;

delete from public.organizations
where id = '22000000-0000-0000-0000-000000000010';

do $$
begin
  if exists (
    select 1
    from public.time_correction_requests
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) then raise exception 'organization teardown retained correction requests'; end if;
  if exists (
    select 1
    from public.time_correction_applications
    where organization_id = '22000000-0000-0000-0000-000000000010'
  ) then raise exception 'organization teardown retained correction applications'; end if;
end;
$$;

rollback;
