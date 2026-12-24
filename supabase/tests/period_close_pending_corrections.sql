-- A month does not close while an open Zeitkorrektur would change it, also
-- when the correction only takes time out of it: a deletion, or an edit that
-- moves time to another month (werk-flow/werkflow-planning#847). After the
-- close nobody could approve it. Once it is decided, the month closes.
-- A clock-out at 00:00 counts for the day it ends, as the guard of the
-- approval counts it.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('84700000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'pending-close-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('84700000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'pending-close-employee@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('84700000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Monatsabschluss',
 '84700000-0000-4000-8000-000000000001', 'PENDCLSE');
insert into public.organization_members (organization_id, user_id, role) values
('84700000-0000-4000-8000-000000000010', '84700000-0000-4000-8000-000000000002', 'employee');
update public.employee_records set entry_date = '2026-06-01'
where organization_id = '84700000-0000-4000-8000-000000000010';
select public.open_time_account(organization_id, id, 0, '2026-06-01', 'Test-Eröffnung',
  '84700000-0000-4000-8000-000000000001', gen_random_uuid(), repeat('a', 64))
from public.employee_records where organization_id = '84700000-0000-4000-8000-000000000010';
insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status)
select entry.id::uuid, '84700000-0000-4000-8000-000000000002', '84700000-0000-4000-8000-000000000010',
  entry.entry_type, entry.recorded_at::timestamptz, true, 'approved'
from (values
  ('84700000-0000-4000-8000-000000000020', 'clock_in', '2026-06-15 08:00+02'),
  ('84700000-0000-4000-8000-000000000021', 'clock_in', '2026-06-30 22:00+02'),
  ('84700000-0000-4000-8000-000000000022', 'clock_out', '2026-07-01 00:00+02'),
  ('84700000-0000-4000-8000-000000000023', 'clock_in', '2026-07-01 00:00+02')
) as entry(id, entry_type, recorded_at);

-- The responsibility snapshot a decision needs: the organization's current timeline revision.
create function pg_temp.timeline_fence() returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '84700000-0000-4000-8000-000000000010'), 0));
$$;

-- Files the employee's request on one recorded entry and returns its id: a
-- deletion without a new time, else an edit to it.
create function pg_temp.file_request(p_entry_id uuid, p_new_time timestamptz default null)
returns uuid language sql as $$
  select (public.create_time_correction_request(
    p_organization_id => entry.organization_id,
    p_subject_employee_record_id => (select id from public.employee_records record
      where record.organization_id = entry.organization_id and record.user_id = entry.user_id),
    p_actor_id => entry.user_id,
    p_operation_id => gen_random_uuid(),
    p_kind => case when p_new_time is null then 'delete' else 'edit' end,
    p_reason => 'Falsch gebucht',
    p_source_scope_key => encode(extensions.digest(entry.id::text, 'sha256'), 'hex'),
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
      jsonb_build_object('entryType', entry.entry_type, 'timestamp', entry.timestamp))),
    p_proposed_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', case when p_new_time is null
      then '[]'::jsonb
      else jsonb_build_array(jsonb_build_object('entryType', entry.entry_type, 'timestamp', p_new_time)) end),
    p_sources => jsonb_build_array(jsonb_build_object('kind', 'legacy_entry', 'id', entry.id,
      'version', (entry.updated_at at time zone 'UTC')::text || '+00')),
    p_responsibility_snapshot => pg_temp.timeline_fence()
  ) ->> 'requestId')::uuid
  from public.time_entries entry where entry.id = p_entry_id;
$$;

-- Prepares June from its current sources and closes it. Returns the refusal, or null when it closed.
create function pg_temp.close_june() returns text language plpgsql as $$
declare
  v_org constant uuid := '84700000-0000-4000-8000-000000000010';
  v_admin constant uuid := '84700000-0000-4000-8000-000000000001';
  v_calculation uuid;
begin
  v_calculation := public.prepare_time_period(v_admin, v_org, '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30'),
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_record_id', record.id,
      'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
      'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false))
      from public.employee_records record where record.organization_id = v_org),
    '[]', '[]', '[]', gen_random_uuid(), repeat('c', 64));
  begin
    perform public.close_time_period(v_admin, v_org,
      (select period_id from public.time_period_calculations where id = v_calculation),
      gen_random_uuid(), repeat('d', 64));
  exception when others then
    return sqlerrm;
  end;
  return null;
end;
$$;
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;

do $$
declare
  v_case record;
  v_request uuid;
  v_refusal text;
begin
  -- Each edit is open for one close of June and is then withdrawn.
  for v_case in select * from (values
    ('an edit that moves time from June to July', '84700000-0000-4000-8000-000000000021'::uuid,
      '2026-07-02 08:00+02'::timestamptz),
    ('an edit of the clock-out that ends 30 June at 00:00', '84700000-0000-4000-8000-000000000022',
      '2026-07-01 06:00+02')
  ) as cases(label, entry_id, new_time) loop
    v_request := pg_temp.file_request(v_case.entry_id, v_case.new_time);
    v_refusal := pg_temp.close_june();
    if v_refusal is distinct from 'period_pending_corrections' then
      raise exception 'June with % pending answered %', v_case.label, coalesce(v_refusal, 'closed');
    end if;
    perform public.withdraw_time_correction(v_request, '84700000-0000-4000-8000-000000000002', gen_random_uuid());
  end loop;

  -- A deletion that only touches July stays open to the end and never holds June.
  perform pg_temp.file_request('84700000-0000-4000-8000-000000000023');

  -- A pending deletion of June time: the close is refused, the deletion can
  -- be approved, and June then closes.
  v_request := pg_temp.file_request('84700000-0000-4000-8000-000000000020');
  v_refusal := pg_temp.close_june();
  if v_refusal is distinct from 'period_pending_corrections' then
    raise exception 'June with a pending deletion of its time answered %', coalesce(v_refusal, 'closed');
  end if;
  perform public.decide_time_correction(v_request, '84700000-0000-4000-8000-000000000001',
    gen_random_uuid(), 1, 'approve', null, pg_temp.timeline_fence());
  if (select status from public.time_correction_requests where id = v_request) is distinct from 'approved' then
    raise exception 'the deletion could not be approved after the refused close';
  end if;
  v_refusal := pg_temp.close_june();
  if v_refusal is not null then
    raise exception 'June did not close after the deletion was approved: %', v_refusal;
  end if;
end;
$$;

rollback;

-- A prepared month whose recorded time changed since does not close: the close
-- answers stale_calculation until the month is prepared again. That holds for
-- an approved Zeitkorrektur that only takes time out of the month, for one on
-- the evening before that runs into it, and for the end at the month's last
-- midnight, which counts for the day it ends.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('11730000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'stale-close-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('11730000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'stale-close-employee@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('11730000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Nachbereitung',
 '11730000-0000-4000-8000-000000000001', 'STALECLS');
insert into public.organization_members (organization_id, user_id, role) values
('11730000-0000-4000-8000-000000000010', '11730000-0000-4000-8000-000000000002', 'employee');
update public.employee_records set entry_date = '2026-05-01'
where organization_id = '11730000-0000-4000-8000-000000000010';
select public.open_time_account(organization_id, id, 0, '2026-05-01', 'Test-Eröffnung',
  '11730000-0000-4000-8000-000000000001', gen_random_uuid(), repeat('a', 64))
from public.employee_records where organization_id = '11730000-0000-4000-8000-000000000010';
insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status)
select ('11730000-0000-4000-8000-0000000000' || entry.suffix)::uuid, '11730000-0000-4000-8000-000000000002',
  '11730000-0000-4000-8000-000000000010', entry.entry_type, entry.recorded_at::timestamptz, true, 'approved'
from (values
  ('30', 'clock_in', '2026-05-30 08:00+02'), ('31', 'clock_out', '2026-05-30 12:00+02'),
  ('34', 'break_end', '2026-05-31 00:00+02'),
  ('32', 'clock_in', '2026-05-31 08:00+02'), ('33', 'clock_out', '2026-05-31 12:00+02'),
  ('20', 'clock_in', '2026-05-31 22:00+02'), ('21', 'clock_out', '2026-06-01 06:00+02'),
  ('22', 'clock_in', '2026-06-15 08:00+02'), ('23', 'clock_out', '2026-06-15 12:00+02'),
  ('24', 'clock_in', '2026-06-30 22:00+02'), ('25', 'clock_out', '2026-07-01 00:00+02'),
  ('26', 'clock_in', '2026-07-10 08:00+02'), ('27', 'clock_out', '2026-07-10 12:00+02')
) as entry(suffix, entry_type, recorded_at);

create function pg_temp.timeline_fence() returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '11730000-0000-4000-8000-000000000010'), 0));
$$;

-- Files the employee's request on recorded entries and returns its id: without a
-- shift a deletion, else an edit that moves them by it.
create function pg_temp.file_request(p_suffixes text[], p_shift interval)
returns uuid language sql as $$
  select (public.create_time_correction_request(
    p_organization_id => '11730000-0000-4000-8000-000000000010',
    p_subject_employee_record_id => (select id from public.employee_records
      where organization_id = '11730000-0000-4000-8000-000000000010'
        and user_id = '11730000-0000-4000-8000-000000000002'),
    p_actor_id => '11730000-0000-4000-8000-000000000002',
    p_operation_id => gen_random_uuid(),
    p_kind => case when p_shift is null then 'delete' else 'edit' end,
    p_reason => 'Falsch gebucht',
    p_source_scope_key => encode(extensions.digest(p_suffixes::text, 'sha256'), 'hex'),
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', jsonb_agg(
      jsonb_build_object('entryType', entry.entry_type, 'timestamp', entry.timestamp) order by entry.timestamp)),
    p_proposed_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', case when p_shift is null
      then '[]'::jsonb
      else jsonb_agg(jsonb_build_object('entryType', entry.entry_type,
        'timestamp', entry.timestamp + p_shift, 'userId', entry.user_id, 'employeeRecordId',
        (select id from public.employee_records record where record.organization_id = entry.organization_id
          and record.user_id = entry.user_id)) order by entry.timestamp) end),
    p_sources => jsonb_agg(jsonb_build_object('kind', 'legacy_entry', 'id', entry.id,
      'version', (entry.updated_at at time zone 'UTC')::text || '+00') order by entry.timestamp),
    p_responsibility_snapshot => pg_temp.timeline_fence()
  ) ->> 'requestId')::uuid
  from public.time_entries entry
  where entry.id = any (select ('11730000-0000-4000-8000-0000000000' || suffix)::uuid from unnest(p_suffixes) suffix);
$$;

-- Prepares June from its current sources and returns the period.
create function pg_temp.prepare_june() returns uuid language plpgsql as $$
declare
  v_calculation uuid;
begin
  v_calculation := public.prepare_time_period(
    '11730000-0000-4000-8000-000000000001', '11730000-0000-4000-8000-000000000010', '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint('11730000-0000-4000-8000-000000000010', '2026-06-01', '2026-06-30'),
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_record_id', record.id,
      'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
      'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false))
      from public.employee_records record
      where record.organization_id = '11730000-0000-4000-8000-000000000010'),
    '[]', '[]', '[]', gen_random_uuid(), repeat('c', 64));
  return (select period_id from public.time_period_calculations where id = v_calculation);
end;
$$;
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;

do $$
declare
  v_case record;
  v_period uuid;
  v_request uuid;
  v_answer text;
  v_wrong text[] := '{}';
begin
  for v_case in select * from (values
    ('an approved deletion of June time', '{22,23}'::text[], null::interval, 'stale_calculation'),
    ('an approved move of June time to July', '{22,23}', '20 days', 'stale_calculation'),
    ('an approved move of July time to June', '{26,27}', '-20 days', 'stale_calculation'),
    ('an approved deletion of the start on 31 May that runs into June', '{20}', null, 'stale_calculation'),
    ('an approved deletion of time on the morning of 31 May', '{32,33}', null, 'stale_calculation'),
    ('an approved deletion of the break end at 00:00 on 31 May', '{34}', null, 'stale_calculation'),
    ('an approved deletion of time on 30 May', '{30,31}', null, 'closed'),
    ('an approved deletion of the end of 30 June at 00:00', '{25}', null, 'stale_calculation'),
    ('an approved deletion of July time', '{26,27}', null, 'closed')
  ) as cases(label, suffixes, shift, expected) loop
    -- Each case is rolled back: its answer leaves the block as the error.
    begin
      v_request := pg_temp.file_request(v_case.suffixes, v_case.shift);
      v_period := pg_temp.prepare_june();
      perform public.decide_time_correction(v_request, '11730000-0000-4000-8000-000000000001',
        gen_random_uuid(), 1, 'approve', null, pg_temp.timeline_fence());
      perform public.close_time_period('11730000-0000-4000-8000-000000000001',
        '11730000-0000-4000-8000-000000000010', v_period, gen_random_uuid(), repeat('d', 64));
      raise exception 'closed';
    exception when others then
      v_answer := sqlerrm;
    end;
    if v_answer is distinct from v_case.expected then
      v_wrong := v_wrong || format('June prepared before %s answered %s', v_case.label, v_answer);
    end if;
  end loop;

  -- An edit of the recorded end itself, without a correction.
  begin
    v_period := pg_temp.prepare_june();
    update public.time_entries set timestamp = '2026-07-01 06:00+02'
    where id = '11730000-0000-4000-8000-000000000025';
    perform public.close_time_period('11730000-0000-4000-8000-000000000001',
      '11730000-0000-4000-8000-000000000010', v_period, gen_random_uuid(), repeat('d', 64));
    raise exception 'closed';
  exception when others then
    v_answer := sqlerrm;
  end;
  if v_answer is distinct from 'stale_calculation' then
    v_wrong := v_wrong || format('June prepared before an edit of its end at 00:00 answered %s', v_answer);
  end if;

  -- After the deletion and a new preparation the month closes.
  begin
    v_request := pg_temp.file_request('{22,23}', null);
    perform public.decide_time_correction(v_request, '11730000-0000-4000-8000-000000000001',
      gen_random_uuid(), 1, 'approve', null, pg_temp.timeline_fence());
    v_period := pg_temp.prepare_june();
    perform public.close_time_period('11730000-0000-4000-8000-000000000001',
      '11730000-0000-4000-8000-000000000010', v_period, gen_random_uuid(), repeat('d', 64));
    raise exception 'closed';
  exception when others then
    v_answer := sqlerrm;
  end;
  if v_answer is distinct from 'closed' then
    v_wrong := v_wrong || format('June prepared after the approved deletion answered %s', v_answer);
  end if;

  -- A live session of that evening that arrives late is no time of June: June stays
  -- prepared, also beside a correction of the same day.
  begin
    v_request := pg_temp.file_request('{32,33}', null);
    perform public.decide_time_correction(v_request, '11730000-0000-4000-8000-000000000001',
      gen_random_uuid(), 1, 'approve', null, pg_temp.timeline_fence());
    v_period := pg_temp.prepare_june();
    perform set_config('app.time_capture_write', 'true', true);
    insert into public.time_sessions (id, organization_id, employee_record_id, user_id, status, started_at, ended_at)
    select '11730000-0000-4000-8000-000000000040', organization_id, id, user_id, 'closed',
      '2026-05-31 18:00+02', '2026-05-31 20:00+02'
    from public.employee_records where organization_id = '11730000-0000-4000-8000-000000000010'
      and user_id = '11730000-0000-4000-8000-000000000002';
    insert into public.time_segments (organization_id, session_id, employee_record_id, kind, allocation_kind,
      started_at, ended_at, start_source, end_source)
    select organization_id, id, employee_record_id, 'work', 'unallocated', started_at, ended_at, 'employee', 'employee'
    from public.time_sessions where id = '11730000-0000-4000-8000-000000000040';
    perform public.close_time_period('11730000-0000-4000-8000-000000000001',
      '11730000-0000-4000-8000-000000000010', v_period, gen_random_uuid(), repeat('d', 64));
    raise exception 'closed';
  exception when others then
    v_answer := sqlerrm;
  end;
  if v_answer is distinct from 'closed' then
    v_wrong := v_wrong || format('June prepared before a late session on 31 May answered %s', v_answer);
  end if;

  if cardinality(v_wrong) > 0 then
    raise exception '%', array_to_string(v_wrong, '; ');
  end if;
end;
$$;

rollback;
