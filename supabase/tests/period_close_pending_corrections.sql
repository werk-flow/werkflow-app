-- A month does not close while an open Zeitkorrektur would change it, also
-- when the correction only takes time out of it: a deletion, or an edit that
-- moves time to another month (werk-flow/werkflow-planning#847). After the
-- close nobody could approve it. Once it is decided, the month closes.
-- A clock-out at 00:00 counts for the day it ends, as the guard of the
-- approval counts it. The same holds for entered time that waits for approval
-- (werk-flow/werkflow-planning#1358).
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

-- Time that waits for approval keeps June open, also when only one entry of a day waits.
do $$
declare
  v_admin constant uuid := '84700000-0000-4000-8000-000000000001';
  v_employee constant uuid := '84700000-0000-4000-8000-000000000002';
  v_org constant uuid := '84700000-0000-4000-8000-000000000010';
  v_case record;
  v_entry uuid;
  v_refusal text;
begin
  -- An end of 31 May at 00:00, a start of 1 July at 00:00 and an entry of the older status
  -- pending_delete stay to the end and never hold June.
  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status) values
    (v_employee, v_org, 'clock_out', '2026-06-01 00:00+02', true, 'pending'),
    (v_employee, v_org, 'clock_in', '2026-07-01 00:00+02', true, 'pending'),
    (v_employee, v_org, 'clock_in', '2026-06-10 08:00+02', true, 'pending_delete');

  for v_case in select * from (values
    ('a start', 'clock_in', '2026-06-01 00:00+02'::timestamptz),
    ('a break start alone', 'break_start', '2026-06-15 10:00+02'),
    ('the end of 30 June at 00:00', 'clock_out', '2026-07-01 00:00+02')
  ) as cases(label, entry_type, recorded_at) loop
    insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
    values (v_employee, v_org, v_case.entry_type, v_case.recorded_at, true, 'pending')
    returning id into v_entry;
    v_refusal := pg_temp.close_june();
    if v_refusal is distinct from 'period_pending_time' then
      raise exception 'June with % waiting for approval answered %', v_case.label, coalesce(v_refusal, 'closed');
    end if;
    perform public.review_time_entries(v_admin, v_org, array[v_entry], 'rejected', array[v_employee]);
  end loop;
end;
$$;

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
    raise exception 'June did not close after every open decision was made: %', v_refusal;
  end if;
end;
$$;

rollback;

-- A prepared month whose recorded time changed since does not close: the close
-- answers stale_calculation until the month is prepared again. That holds for
-- an approved Zeitkorrektur that only takes time out of the month, for one on
-- the evening before that runs into it, and for the end at the month's last
-- midnight, which counts for the day it ends. A month prepared before a break end
-- stopped ending work is stale too, although none of its entries changed.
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

-- Prepares a month from its current sources and returns the period. Each result names the day from
-- which its Zeitkonto counts. `p_opening` replaces that; an empty object leaves it out.
create function pg_temp.prepare_month(p_start date, p_findings jsonb default '[]', p_opening jsonb default null)
returns uuid language plpgsql as $$
declare
  v_end constant date := p_start + interval '1 month - 1 day';
  v_calculation uuid;
begin
  v_calculation := public.prepare_time_period(
    '11730000-0000-4000-8000-000000000001', '11730000-0000-4000-8000-000000000010', p_start, v_end,
    app_private.compute_p1_23_source_fingerprint('11730000-0000-4000-8000-000000000010', p_start, v_end),
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_record_id', record.id,
      'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
      'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false)
      || coalesce(p_opening, jsonb_build_object('account_opened_on', (
        select account.opened_on from public.time_accounts account where account.employee_record_id = record.id))))
      from public.employee_records record
      where record.organization_id = '11730000-0000-4000-8000-000000000010'),
    '[]', '[]', p_findings, gen_random_uuid(), repeat('c', 64));
  return (select period_id from public.time_period_calculations where id = v_calculation);
end;
$$;

-- Closes the prepared month. Returns the refusal, or 'closed'.
create function pg_temp.close_month(p_period uuid) returns text language plpgsql as $$
begin
  perform public.close_time_period('11730000-0000-4000-8000-000000000001',
    '11730000-0000-4000-8000-000000000010', p_period, gen_random_uuid(), repeat('d', 64));
  return 'closed';
exception when others then
  return sqlerrm;
end;
$$;

-- This fixture has no school days, standby rules, earlier employments or closures.
create function pg_temp.month_fingerprint_before(p_start date, p_end date, p_extra jsonb default '{}')
returns text language sql as $$
  select encode(extensions.digest((jsonb_build_object(
    'period_sources', app_private.compute_p1_23_source_fingerprint_base(
      '11730000-0000-4000-8000-000000000010', p_start, p_end),
    'holiday_settings', coalesce((
      select jsonb_build_object('holiday_region', holiday_region, 'holiday_region_history', holiday_region_history)
      from public.organization_settings where organization_id = '11730000-0000-4000-8000-000000000010'
    ), '{}'::jsonb),
    'closure_days', '[]'::jsonb
  ) || p_extra)::text, 'sha256'), 'hex');
$$;

-- Omit only older_break_ends so the July cases still test that part in isolation.
create function pg_temp.july_fingerprint_before() returns text language sql as $$
  select pg_temp.month_fingerprint_before('2026-07-01', '2026-07-31',
    jsonb_build_object('older_day_ends', jsonb_agg(id order by id)))
  from public.time_entries
  where organization_id = '11730000-0000-4000-8000-000000000010'
    and status = 'approved' and timestamp >= '2026-06-30 00:00+02' and timestamp < '2026-08-01 00:00+02';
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
      v_period := pg_temp.prepare_month('2026-06-01');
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
    v_period := pg_temp.prepare_month('2026-06-01');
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
    v_period := pg_temp.prepare_month('2026-06-01');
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
    v_period := pg_temp.prepare_month('2026-06-01');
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

savepoint older_night;

-- The evening identifies a night across the month boundary. September's own
-- entries must not invalidate an August preparation.
do $$
declare
  v_org constant uuid := '11730000-0000-4000-8000-000000000010';
  v_employee constant uuid := '11730000-0000-4000-8000-000000000002';
  v_august text;
begin
  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status) values
    (v_employee, v_org, 'clock_in', '2026-08-31 20:00+02', true, 'approved'),
    (v_employee, v_org, 'clock_out', '2026-09-01 04:00+02', true, 'approved');
  v_august := app_private.compute_p1_23_source_fingerprint(v_org, '2026-08-01', '2026-08-31');
  if v_august is not distinct from pg_temp.month_fingerprint_before('2026-08-01', '2026-08-31') then
    raise exception 'August with an older night into September kept its old fingerprint';
  end if;

  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
  values (v_employee, v_org, 'clock_in', '2026-09-01 09:00+02', true, 'approved');
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-08-01', '2026-08-31') is distinct from v_august then
    raise exception 'An approved start on 1 September changed the August fingerprint';
  end if;
end;
$$;

rollback to savepoint older_night;

-- Each source alone must invalidate a calculation made under the old rule.
do $$
declare
  v_org constant uuid := '11730000-0000-4000-8000-000000000010';
  v_employee constant uuid := '11730000-0000-4000-8000-000000000002';
  v_end public.time_entries%rowtype;
  v_september text;
  v_request uuid;
begin
  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
  values (v_employee, v_org, 'clock_out', '2026-10-01 00:00+02', true, 'approved')
  returning * into v_end;
  v_september := app_private.compute_p1_23_source_fingerprint(v_org, '2026-09-01', '2026-09-30');
  if v_september is not distinct from pg_temp.month_fingerprint_before('2026-09-01', '2026-09-30',
    jsonb_build_object('last_midnight_ends', jsonb_build_array(v_end))) then
    raise exception 'September with only a clock-out at its closing midnight kept its old fingerprint';
  end if;

  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
  values (v_employee, v_org, 'clock_in', v_end.timestamp, true, 'approved');
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-09-01', '2026-09-30') is distinct from v_september then
    raise exception 'A start at midnight on 1 October changed the September fingerprint';
  end if;

  -- Move 10 July to 1 August. August has no recorded entry of its own.
  v_request := pg_temp.file_request('{26,27}', '22 days');
  perform public.decide_time_correction(v_request, '11730000-0000-4000-8000-000000000001',
    gen_random_uuid(), 1, 'approve', null, pg_temp.timeline_fence());
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-08-01', '2026-08-31')
    is not distinct from pg_temp.month_fingerprint_before('2026-08-01', '2026-08-31') then
    raise exception 'August with only a correction kept its old fingerprint';
  end if;
end;
$$;

rollback to savepoint older_night;

-- The same rows gave an older night eight hours before the one-day rule.
-- Only the fingerprint on the prepared calculation comes from the old rule.
do $$
declare
  v_org constant uuid := '11730000-0000-4000-8000-000000000010';
  v_employee constant uuid := '11730000-0000-4000-8000-000000000002';
  v_period uuid;
  v_before text;
  v_answer text;
begin
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-08-01', '2026-08-31')
    is distinct from pg_temp.month_fingerprint_before('2026-08-01', '2026-08-31') then
    raise exception 'August without older entries changed its fingerprint';
  end if;

  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status) values
    (v_employee, v_org, 'clock_in', '2026-08-20 20:00+02', true, 'approved'),
    (v_employee, v_org, 'clock_out', '2026-08-21 04:00+02', true, 'approved');
  v_before := pg_temp.month_fingerprint_before('2026-08-01', '2026-08-31');
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-08-01', '2026-08-31')
    is not distinct from v_before then
    raise exception 'August with an older night kept its old fingerprint';
  end if;

  v_period := pg_temp.prepare_month('2026-08-01');
  set local role postgres;
  set local session_replication_role = replica;
  update public.time_period_calculations set source_fingerprint = v_before
  where id = (select current_calculation_id from public.time_periods where id = v_period);
  set local session_replication_role = origin;
  set local role service_role;
  v_answer := pg_temp.close_month(v_period);
  if v_answer is distinct from 'stale_calculation' then
    raise exception 'August prepared with an older night answered %', v_answer;
  end if;
end;
$$;

rollback to savepoint older_night;

-- A month with a counting vacation or sickness that was prepared before days off stopped
-- counting minutes of it (werk-flow/werkflow-planning#1535) does not close until it is
-- prepared again. Every other prepared month closes as before.
do $$
declare
  v_org constant uuid := '11730000-0000-4000-8000-000000000010';
  v_record uuid;
  v_case record;
  v_period uuid;
  v_answers text[];
  v_wrong text[] := '{}';
begin
  set local role postgres;
  select id into strict v_record from public.employee_records
  where organization_id = v_org and user_id = '11730000-0000-4000-8000-000000000002';
  for v_case in select * from (values
    ('no absence', null, null::date, null::date, null, '{closed}'::text[]),
    ('an approved vacation', 'vacation', '2026-08-10', '2026-08-11', 'approved', '{stale_calculation,closed}'),
    ('a vacation that ends on 1 August', 'vacation', '2026-07-28', '2026-08-01', 'approved', '{stale_calculation,closed}'),
    ('a sickness from 31 August', 'sickness', '2026-08-31', '2026-09-02', 'reported', '{stale_calculation,closed}'),
    ('a sickness without an end', 'sickness', '2026-07-20', null, 'reported', '{stale_calculation,closed}'),
    ('a pending vacation', 'vacation', '2026-08-10', '2026-08-11', 'pending', '{closed}'),
    ('a cancelled sickness', 'sickness', '2026-08-10', '2026-08-11', 'cancelled', '{closed}'),
    ('a vacation until 31 July', 'vacation', '2026-07-28', '2026-07-31', 'approved', '{closed}'),
    ('a sickness from 1 September', 'sickness', '2026-09-01', null, 'reported', '{closed}')
  ) as cases(label, kind, first_day, last_day, status, expected) loop
    begin
      if v_case.kind = 'vacation' then
        insert into public.vacation_requests (organization_id, employee_record_id, start_date, end_date, status)
        values (v_org, v_record, v_case.first_day, v_case.last_day, v_case.status);
      elsif v_case.kind = 'sickness' then
        insert into public.sickness_reports (organization_id, employee_record_id, start_date, end_date, status)
        values (v_org, v_record, v_case.first_day, v_case.last_day, v_case.status);
      end if;
      v_period := pg_temp.prepare_month('2026-08-01');
      set local session_replication_role = replica;
      update public.time_period_calculations
      set source_fingerprint = pg_temp.month_fingerprint_before('2026-08-01', '2026-08-31')
      where id = (select current_calculation_id from public.time_periods where id = v_period);
      set local session_replication_role = origin;
      v_answers := array[pg_temp.close_month(v_period)];
      if v_answers is distinct from '{closed}' then
        v_answers := v_answers || pg_temp.close_month(pg_temp.prepare_month('2026-08-01'));
      end if;
      raise exception 'rolled back';
    exception when others then
      if sqlerrm is distinct from 'rolled back' then raise; end if;
    end;
    if v_answers is distinct from v_case.expected then
      v_wrong := v_wrong || format('August with %s, prepared under the old rule for days off, answered %s',
        v_case.label, v_answers);
    end if;
  end loop;
  if cardinality(v_wrong) > 0 then
    raise exception '%', array_to_string(v_wrong, '; ');
  end if;
end;
$$;

rollback to savepoint older_night;

-- A month in which an account opens after the first day, prepared before an account counted only
-- from its opening date (werk-flow/werkflow-planning#1532), does not close until it is prepared
-- again. Every other prepared month keeps its fingerprint and closes as before.
-- The app from before that change reads the new fingerprint too. It names no day, so such a month
-- refuses its numbers, and those counted from another day.
do $$
declare
  v_org constant uuid := '11730000-0000-4000-8000-000000000010';
  v_account uuid;
  v_case record;
  v_period uuid;
  v_before text;
  v_is_same boolean;
  v_opening jsonb;
  v_answers text[];
  v_wrong text[] := '{}';
begin
  set local role postgres;
  select account.id into strict v_account
  from public.time_accounts account
  join public.employee_records record on record.id = account.employee_record_id
  where record.organization_id = v_org and record.user_id = '11730000-0000-4000-8000-000000000002';
  for v_case in select * from (values
    ('31 July', '2026-07-31'::date, true, '{closed}'::text[]),
    ('1 August', '2026-08-01', true, '{closed}'),
    ('2 August', '2026-08-02', false, '{stale_calculation,closed}'),
    ('16 August', '2026-08-16', false, '{stale_calculation,closed}'),
    ('31 August', '2026-08-31', false, '{stale_calculation,closed}'),
    ('1 September', '2026-09-01', true, '{closed}')
  ) as cases(label, opened_on, expected_same, expected) loop
    begin
      perform public.correct_time_account_opening_date(v_org, v_account, v_case.opened_on, 'Falsches Datum',
        '11730000-0000-4000-8000-000000000001', gen_random_uuid(), repeat('e', 64));
      v_before := pg_temp.month_fingerprint_before('2026-08-01', '2026-08-31');
      v_is_same := app_private.compute_p1_23_source_fingerprint(v_org, '2026-08-01', '2026-08-31') = v_before;
      foreach v_opening in array array['{}', '{"account_opened_on": "2026-08-03"}']::jsonb[] loop
        begin
          perform pg_temp.prepare_month('2026-08-01', p_opening => v_opening);
          v_answers := array['prepared'];
        exception when others then
          v_answers := array[sqlerrm];
        end;
        if v_answers is distinct from array[case when v_case.expected_same then 'prepared' else 'stale_source_fingerprint' end] then
          v_wrong := v_wrong || format('August with an account opened on %s, counted from %s, answered %s',
            v_case.label, v_opening, v_answers);
        end if;
      end loop;
      v_period := pg_temp.prepare_month('2026-08-01');
      set local session_replication_role = replica;
      update public.time_period_calculations set source_fingerprint = v_before
      where id = (select current_calculation_id from public.time_periods where id = v_period);
      set local session_replication_role = origin;
      v_answers := array[pg_temp.close_month(v_period)];
      if v_answers is distinct from '{closed}' then
        v_answers := v_answers || pg_temp.close_month(pg_temp.prepare_month('2026-08-01'));
      end if;
      raise exception 'rolled back';
    exception when others then
      if sqlerrm is distinct from 'rolled back' then raise; end if;
    end;
    if v_is_same is distinct from v_case.expected_same or v_answers is distinct from v_case.expected then
      v_wrong := v_wrong || format(
        'August with an account opened on %s, prepared before, kept its fingerprint: %s, and answered %s',
        v_case.label, v_is_same, v_answers);
    end if;
  end loop;
  if cardinality(v_wrong) > 0 then
    raise exception '%', array_to_string(v_wrong, '; ');
  end if;
end;
$$;

rollback to savepoint older_night;

-- An older approved break end in the month or on the day before it changes the
-- month's fingerprint. A month without one keeps the fingerprint it had.
do $$
declare
  v_case record;
  v_is_same boolean;
  v_wrong text[] := '{}';
begin
  if app_private.compute_p1_23_source_fingerprint('11730000-0000-4000-8000-000000000010', '2026-07-01', '2026-07-31')
    is distinct from pg_temp.july_fingerprint_before() then
    v_wrong := v_wrong || 'July without a break end has another fingerprint than before'::text;
  end if;
  for v_case in select * from (values
    ('an approved break end in July', 'break_end', '2026-07-20 23:30+02'::timestamptz, 'approved', false),
    ('an approved break end on 30 June', 'break_end', '2026-06-30 10:00+02', 'approved', false),
    ('an approved break end on 29 June', 'break_end', '2026-06-29 10:00+02', 'approved', true),
    ('a refused break end in July', 'break_end', '2026-07-20 23:30+02', 'rejected', true),
    ('an approved break start in July', 'break_start', '2026-07-20 23:30+02', 'approved', true)
  ) as cases(label, entry_type, recorded_at, status, expected_same) loop
    begin
      insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
      values ('11730000-0000-4000-8000-000000000002', '11730000-0000-4000-8000-000000000010',
        v_case.entry_type, v_case.recorded_at, true, v_case.status::public.time_entry_status);
      v_is_same := app_private.compute_p1_23_source_fingerprint(
        '11730000-0000-4000-8000-000000000010', '2026-07-01', '2026-07-31') = pg_temp.july_fingerprint_before();
      raise exception 'rolled back';
    exception when others then
      if sqlerrm is distinct from 'rolled back' then raise; end if;
    end;
    if v_is_same is distinct from v_case.expected_same then
      v_wrong := v_wrong || format('%s: the fingerprint is the one from before: %s', v_case.label, v_is_same);
    end if;
  end loop;
  if cardinality(v_wrong) > 0 then
    raise exception '%', array_to_string(v_wrong, '; ');
  end if;
end;
$$;

-- July holds work before a break whose start was refused, and was prepared before
-- a break end stopped ending work: the close refuses until it is prepared and
-- approved again. A July that was already closed reopens, then asks for the same.
do $$
declare
  v_findings constant jsonb := jsonb_build_array(jsonb_build_object(
    'employee_record_id', null, 'local_date', null, 'finding_kind', 'positive_overtime',
    'severity', 'approval_required', 'source_fingerprint', repeat('e', 64), 'explanation', '{"minutes":60}'::jsonb));
  v_period uuid;
  v_answers text[] := '{}';
begin
  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
  select '11730000-0000-4000-8000-000000000002', '11730000-0000-4000-8000-000000000010',
    entry.entry_type, entry.recorded_at::timestamptz, true, entry.status::public.time_entry_status
  from (values
    ('clock_in', '2026-07-20 21:00+02', 'approved'), ('break_start', '2026-07-20 23:00+02', 'rejected'),
    ('break_end', '2026-07-20 23:30+02', 'approved'), ('clock_out', '2026-07-20 23:50+02', 'approved')
  ) as entry(entry_type, recorded_at, status);

  for v_round in 1..2 loop
    -- Round 1 reads an open July, round 2 the July that round 1 closed.
    if v_round = 1 then
      v_period := pg_temp.prepare_month('2026-07-01', v_findings);
    end if;
    -- A calculation is immutable, so only its owner without the triggers can put
    -- the fingerprint from before the change on it.
    set local role postgres;
    set local session_replication_role = replica;
    update public.time_period_calculations set source_fingerprint = pg_temp.july_fingerprint_before()
    where id = (select current_calculation_id from public.time_periods where id = v_period);
    set local session_replication_role = origin;
    set local role service_role;
    if v_round = 2 then
      perform public.reopen_time_period('11730000-0000-4000-8000-000000000001',
        '11730000-0000-4000-8000-000000000010', v_period, 'Nachtrag', gen_random_uuid(), repeat('f', 64));
      v_answers := v_answers || (select state::text from public.time_periods where id = v_period);
    end if;
    v_answers := v_answers || pg_temp.close_month(v_period);
    v_period := pg_temp.prepare_month('2026-07-01', v_findings);
    v_answers := v_answers || pg_temp.close_month(v_period);
    perform public.decide_time_period_finding('11730000-0000-4000-8000-000000000001',
      '11730000-0000-4000-8000-000000000010', finding.id, 'approved', 'Geprüft', gen_random_uuid())
    from public.time_period_findings finding
    where finding.calculation_id = (select current_calculation_id from public.time_periods where id = v_period);
    v_answers := v_answers || pg_temp.close_month(v_period);
  end loop;
  if v_answers is distinct from array[
    'stale_calculation', 'approval_required_finding', 'closed',
    'reopened', 'stale_calculation', 'approval_required_finding', 'closed'
  ] then
    raise exception 'July prepared before the change answered %', v_answers;
  end if;
end;
$$;

rollback;
