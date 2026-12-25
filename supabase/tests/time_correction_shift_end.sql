\connect postgres supabase_admin
begin;
create extension if not exists pgrowlocks with schema extensions;
set local search_path = public, extensions, pg_temp;
set local role postgres;

-- werk-flow/werkflow-planning#1170: the deletion of a live shift's last part
-- ends the shift where its last break began, so it is a `delete` that proposes
-- facts and names several live segments. The database
-- 1. takes it, keeps every named segment with its version and locks each one,
-- 2. refuses it when any one of them changed or belongs to another person or company,
-- 3. refuses it when any day of the stretch lies in a closed month, on filing and on approval,
-- 4. applies one correction to a segment: a second one is refused on filing, and
--    on approval alone and in a batch, and leaves nothing behind.

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('11700000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'shift-end-' || n || '@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Erika","last_name":"Beispiel"}'::jsonb, now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('11700000-0000-4000-8000-000000000010', 'Beispiel Haustechnik', '11700000-0000-4000-8000-000000000001', 'SHIFTEND1'),
  ('11700000-0000-4000-8000-000000000011', 'Andere Haustechnik', '11700000-0000-4000-8000-000000000004', 'SHIFTEND2');
insert into public.organization_members (organization_id, user_id, role) values
  ('11700000-0000-4000-8000-000000000010', '11700000-0000-4000-8000-000000000002', 'employee'),
  ('11700000-0000-4000-8000-000000000010', '11700000-0000-4000-8000-000000000003', 'employee'),
  ('11700000-0000-4000-8000-000000000011', '11700000-0000-4000-8000-000000000003', 'employee');

create function pg_temp.record_of(p_user integer, p_organization integer default 0) returns uuid language sql as $$
  select id from public.employee_records
  where user_id = ('11700000-0000-4000-8000-00000000000' || p_user)::uuid
    and organization_id = ('11700000-0000-4000-8000-00000000001' || p_organization)::uuid;
$$;
create function pg_temp.segment(p_shift integer, p_part integer) returns uuid language sql as $$
  select ('11700000-0000-4000-8000-0000000' || p_shift || '0' || p_part)::uuid;
$$;

-- A shift as live capture records it: work, a break of half an hour, work, two hours each.
create function pg_temp.record_shift(
  p_shift integer, p_started_at timestamptz, p_user integer default 2, p_organization integer default 0
) returns void language sql as $$
  insert into public.time_sessions (
    id, organization_id, employee_record_id, user_id, status, started_at, ended_at
  ) values (
    pg_temp.segment(p_shift, 0), ('11700000-0000-4000-8000-00000000001' || p_organization)::uuid,
    pg_temp.record_of(p_user, p_organization), ('11700000-0000-4000-8000-00000000000' || p_user)::uuid,
    'closed', p_started_at, p_started_at + interval '4 hours 30 minutes'
  );
  insert into public.time_segments (
    id, organization_id, session_id, employee_record_id, kind, allocation_kind,
    started_at, ended_at, start_source, end_source
  )
  select pg_temp.segment(p_shift, part), ('11700000-0000-4000-8000-00000000001' || p_organization)::uuid,
    pg_temp.segment(p_shift, 0), pg_temp.record_of(p_user, p_organization),
    kind::public.time_segment_kind, allocation::public.time_allocation_kind,
    p_started_at + started, p_started_at + ended, 'employee', 'employee'
  from (values
    (1, 'work', 'unallocated', interval '0', interval '2 hours'),
    (2, 'break', 'none', interval '2 hours', interval '2 hours 30 minutes'),
    (3, 'work', 'unallocated', interval '2 hours 30 minutes', interval '4 hours 30 minutes')
  ) parts(part, kind, allocation, started, ended);
$$;

-- The versions the app read, in the order of the shift.
create function pg_temp.sources(p_segments uuid[]) returns jsonb language plpgsql as $$
begin
  perform set_config('TimeZone', 'UTC', true);
  return (
    select jsonb_agg(jsonb_build_object('kind', 'canonical_segment', 'id', id, 'version', updated_at::text) order by place)
    from unnest(p_segments) with ordinality named(segment_id, place)
    join public.time_segments on id = segment_id
  );
end;
$$;
create function pg_temp.fact(p_entry_type text, p_at timestamptz) returns jsonb language sql as $$
  select jsonb_build_object('factId', p_entry_type || extract(epoch from p_at), 'employeeRecordId', pg_temp.record_of(2),
    'userId', '11700000-0000-4000-8000-000000000002', 'entryType', p_entry_type, 'timestamp', p_at,
    'jobId', null, 'activityKind', 'work', 'isManual', false);
$$;
create function pg_temp.fence() returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '11700000-0000-4000-8000-000000000010'), 0));
$$;
create function pg_temp.file(
  p_scope text, p_kind text, p_sources jsonb, p_before jsonb[], p_proposed jsonb[]
) returns uuid language sql as $$
  select (public.create_time_correction_request(
    p_organization_id => '11700000-0000-4000-8000-000000000010',
    p_subject_employee_record_id => pg_temp.record_of(2),
    p_actor_id => '11700000-0000-4000-8000-000000000002',
    p_operation_id => gen_random_uuid(), p_kind => p_kind, p_reason => 'Nicht gearbeitet',
    p_source_scope_key => encode(sha256(p_scope::bytea), 'hex'), p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', to_jsonb(p_before)),
    p_proposed_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', to_jsonb(p_proposed)),
    p_sources => p_sources, p_responsibility_snapshot => pg_temp.fence(), p_request => '{}'::jsonb
  ) ->> 'requestId')::uuid;
$$;
-- Deletes the last work of a shift that began at `p_started_at`; `p_sources` replaces what it names.
create function pg_temp.end_shift(
  p_shift integer, p_started_at timestamptz, p_sources jsonb default null
) returns uuid language sql as $$
  select pg_temp.file(
    'last part of ' || p_shift, 'delete',
    coalesce(p_sources, pg_temp.sources(array[pg_temp.segment(p_shift, 1), pg_temp.segment(p_shift, 2), pg_temp.segment(p_shift, 3)])),
    array[
      pg_temp.fact('clock_in', p_started_at), pg_temp.fact('break_start', p_started_at + interval '2 hours'),
      pg_temp.fact('break_end', p_started_at + interval '2 hours 30 minutes'),
      pg_temp.fact('clock_out', p_started_at + interval '4 hours 30 minutes')
    ],
    array[pg_temp.fact('clock_in', p_started_at), pg_temp.fact('clock_out', p_started_at + interval '2 hours')]
  );
$$;
-- Moves the start of a shift's first work.
create function pg_temp.move_start(p_shift integer, p_started_at timestamptz) returns uuid language sql as $$
  select pg_temp.file(
    'first part of ' || p_shift, 'edit', pg_temp.sources(array[pg_temp.segment(p_shift, 1)]),
    array[pg_temp.fact('clock_in', p_started_at)],
    array[pg_temp.fact('clock_in', p_started_at - interval '10 minutes')]
  );
$$;
create function pg_temp.approve(p_request uuid) returns jsonb language sql as $$
  select public.decide_time_correction(
    p_request, '11700000-0000-4000-8000-000000000001', gen_random_uuid(), 1, 'approve', null, pg_temp.fence());
$$;
create function pg_temp.approve_together(p_first uuid, p_second uuid) returns jsonb language sql as $$
  select public.decide_time_correction_batch(
    array[p_first, p_second], '11700000-0000-4000-8000-000000000001',
    array[gen_random_uuid(), gen_random_uuid()], array[1, 1]::bigint[], 'approve', null, pg_temp.fence());
$$;
-- The named segments that hold a row lock against any other writer.
create function pg_temp.locked(p_shift integer) returns bigint language sql as $$
  select count(*) from public.time_segments segment
  join pgrowlocks('public.time_segments') held on held.locked_row = segment.ctid
  where segment.session_id = pg_temp.segment(p_shift, 0) and 'For Update' = any (held.modes);
$$;
create function pg_temp.close_month(p_first date) returns void language plpgsql as $$
declare
  v_period constant uuid := gen_random_uuid();
  v_version constant uuid := gen_random_uuid();
begin
  -- The close version only satisfies the closed state's constraint; the replica
  -- role skips the foreign keys to a calculation.
  set local session_replication_role = replica;
  insert into public.time_periods (
    id, organization_id, period_start_date, period_end_date, prepared_by, state, current_close_version_id
  ) values (
    v_period, '11700000-0000-4000-8000-000000000010', p_first, (p_first + interval '1 month - 1 day')::date,
    '11700000-0000-4000-8000-000000000001', 'closed', v_version
  );
  insert into public.time_period_close_versions (
    id, organization_id, period_id, calculation_id, closed_by, version, source_fingerprint,
    opening_balance_total_minutes, period_delta_total_minutes, closing_balance_total_minutes
  ) values (
    v_version, '11700000-0000-4000-8000-000000000010', v_period, gen_random_uuid(),
    '11700000-0000-4000-8000-000000000001', 1, repeat('a', 64), 0, 0, 0
  );
  set local session_replication_role = origin;
end;
$$;
-- The error a statement raises, or null. What the statement wrote before is undone.
create function pg_temp.refusal(p_statement text) returns text language plpgsql as $$
begin
  execute p_statement;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: % instead of %', p_what, coalesce(p_actual, 'accepted'), coalesce(p_expected, 'accepted'); end if;
end;
$$;

set local session_replication_role = replica;
-- Shifts 201 to 205 in October. 206 starts on the last evening of September and ends in October,
-- 207 on the last evening of October.
select pg_temp.record_shift(201, '2026-10-05T06:00:00Z'), pg_temp.record_shift(202, '2026-10-06T06:00:00Z'),
  pg_temp.record_shift(203, '2026-10-07T06:00:00Z'), pg_temp.record_shift(204, '2026-10-08T06:00:00Z'),
  pg_temp.record_shift(205, '2026-10-09T06:00:00Z'), pg_temp.record_shift(206, '2026-09-30T20:00:00Z'),
  pg_temp.record_shift(207, '2026-10-31T21:00:00Z'),
  -- A colleague's shift, and the colleague's shift in another company.
  pg_temp.record_shift(208, '2026-10-05T06:00:00Z', 3), pg_temp.record_shift(209, '2026-10-05T06:00:00Z', 3, 1);
set local session_replication_role = origin;

-- 1. Filed: every segment is a source with its version, and locked.
do $$
declare
  v_request uuid := pg_temp.end_shift(201, '2026-10-05T06:00:00Z');
begin
  perform pg_temp.expect('the segments the request names', (
    select string_agg(source.time_segment_id::text, ',' order by source.ordinal)
    from public.time_correction_request_sources source
    join public.time_segments segment on segment.id = source.time_segment_id
    where source.request_id = v_request and source.source_version = (segment.updated_at at time zone 'UTC')::text || '+00'
  ), concat_ws(',', pg_temp.segment(201, 1), pg_temp.segment(201, 2), pg_temp.segment(201, 3)));
  perform pg_temp.expect('the segments locked on filing', pg_temp.locked(201)::text, '3');
  perform pg_temp.expect('the segments locked without a request', pg_temp.locked(202)::text, '0');

  perform pg_temp.approve(v_request);
  perform pg_temp.expect('the segments the approval applied', (
    select count(*)::text from public.time_correction_applications application
    join app_private.time_correction_applied_sources applied on applied.application_id = application.id
    where application.request_id = v_request and jsonb_array_length(application.applied_snapshot -> 'facts') = 2
  ), '3');
end;
$$;

-- 2. Any one segment that changed or is foreign refuses the request.
do $$
declare
  v_named constant uuid[] := array[pg_temp.segment(202, 1), pg_temp.segment(202, 2), pg_temp.segment(202, 3)];
  v_sources constant jsonb := pg_temp.sources(v_named);
  v_foreign uuid;
begin
  for v_part in 1..3 loop
    perform pg_temp.expect('an older version of part ' || v_part, pg_temp.refusal(format(
      'select pg_temp.end_shift(202, %L, %L)', '2026-10-06T06:00:00Z',
      jsonb_set(v_sources, array[(v_part - 1)::text, 'version'], '"2026-10-01 00:00:00+00"')
    )), 'time_correction_source_stale_or_wrong_subject');
    foreach v_foreign in array array[pg_temp.segment(208, v_part), pg_temp.segment(209, v_part)] loop
      perform pg_temp.expect('a foreign part ' || v_part, pg_temp.refusal(format(
        'select pg_temp.end_shift(202, %L, %L)', '2026-10-06T06:00:00Z',
        jsonb_set(v_sources, array[(v_part - 1)::text], pg_temp.sources(array[v_foreign]) -> 0)
      )), 'time_correction_source_stale_or_wrong_subject');
    end loop;
  end loop;
end;
$$;

-- 2b. Any one segment that changes while the request waits refuses the approval.
do $$
declare
  v_request constant uuid := pg_temp.end_shift(202, '2026-10-06T06:00:00Z');
begin
  for v_part in 1..3 loop
    begin
      set local session_replication_role = replica;
      update public.time_segments set updated_at = updated_at + interval '1 second' where id = pg_temp.segment(202, v_part);
      set local session_replication_role = origin;
      perform pg_temp.approve(v_request);
      raise exception 'approved';
    exception when others then
      perform pg_temp.expect('the approval after a change of part ' || v_part, sqlerrm, 'time_correction_stale_source');
    end;
  end loop;
  perform pg_temp.expect('the approval without a change', pg_temp.refusal(format('select pg_temp.approve(%L)', v_request)), null);
end;
$$;

-- 3. Two corrections of one shift wait: one approval wins, whichever comes first.
do $$
declare
  v_applied constant text := 'time_correction_source_already_applied';
  v_ends_shift uuid;
  v_moves_start uuid;
begin
  v_ends_shift := pg_temp.end_shift(203, '2026-10-07T06:00:00Z');
  v_moves_start := pg_temp.move_start(203, '2026-10-07T06:00:00Z');
  perform pg_temp.expect('both in one batch',
    pg_temp.refusal(format('select pg_temp.approve_together(%L, %L)', v_ends_shift, v_moves_start)), v_applied);
  perform pg_temp.expect('both in one batch, the other way round',
    pg_temp.refusal(format('select pg_temp.approve_together(%L, %L)', v_moves_start, v_ends_shift)), v_applied);
  perform pg_temp.expect('corrections a refused batch left', (
    select count(*)::text from public.time_correction_applications where request_id in (v_ends_shift, v_moves_start)
  ), '0');
  perform pg_temp.approve(v_ends_shift);
  perform pg_temp.expect('the start after the deletion',
    pg_temp.refusal(format('select pg_temp.approve(%L)', v_moves_start)), v_applied);

  v_ends_shift := pg_temp.end_shift(204, '2026-10-08T06:00:00Z');
  v_moves_start := pg_temp.move_start(204, '2026-10-08T06:00:00Z');
  perform pg_temp.approve(v_moves_start);
  perform pg_temp.expect('the deletion after the start',
    pg_temp.refusal(format('select pg_temp.approve(%L)', v_ends_shift)), v_applied);
  perform pg_temp.expect('the status of the refused deletion', (
    select status::text from public.time_correction_requests where id = v_ends_shift
  ), 'submitted');

  -- A deletion filed after an earlier part was corrected.
  perform pg_temp.approve(pg_temp.move_start(205, '2026-10-09T06:00:00Z'));
  perform pg_temp.expect('a deletion that names a corrected part',
    pg_temp.refusal($call$select pg_temp.end_shift(205, '2026-10-09T06:00:00Z')$call$), v_applied);
end;
$$;

-- 4. A closed month on either side of the stretch, though the deleted part lies in the open one.
do $$
declare
  v_request constant uuid := pg_temp.end_shift(207, '2026-10-31T21:00:00Z');
begin
  perform pg_temp.close_month('2026-09-01');
  perform pg_temp.expect('a shift that began in the closed month',
    pg_temp.refusal($call$select pg_temp.end_shift(206, '2026-09-30T20:00:00Z')$call$), 'period_closed');
  perform pg_temp.close_month('2026-10-01');
  perform pg_temp.expect('the approval after its first month closed',
    pg_temp.refusal(format('select pg_temp.approve(%L)', v_request)), 'period_closed');
end;
$$;

rollback;
