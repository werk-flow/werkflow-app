\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
set local role postgres;

-- werk-flow/werkflow-planning#1336: a break start captured without signal follows the break rule in
-- force when it was captured, a tap with signal the rule in force now. Each worker works since four
-- hours. The rule was manual, and automatic from an hour ago on.
-- 1. A break captured under the manual rule is recorded at its captured time.
-- 2. One captured under the automatic rule is refused, also once the rule is manual again.
-- 3. A tap with signal follows the rule in force now.
-- 4. The manual rule of its time never carries a break past the 24 hours a captured time may wait.
-- 5. Without a recorded version the stored rule counts.

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('13360000-0000-4000-8000-0000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'captured-break-' || n || '@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Erika","last_name":"Beispiel"}'::jsonb, now(), now()
from generate_series(10, 14) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13360000-0000-4000-8000-000000000001', 'Beispiel Haustechnik', '13360000-0000-4000-8000-000000000010', 'CAPBREAK1');
insert into public.organization_members (organization_id, user_id, role)
select '13360000-0000-4000-8000-000000000001', ('13360000-0000-4000-8000-0000000000' || n)::uuid, 'employee'
from generate_series(11, 14) n;

create function pg_temp.session_of(p_worker integer) returns uuid language sql as $$
  select ('13360000-0000-4000-8000-000000' || p_worker || '0000')::uuid;
$$;
set local session_replication_role = replica;
insert into public.time_sessions (id, organization_id, employee_record_id, user_id, status, started_at)
select pg_temp.session_of(n), employee.organization_id, employee.id, employee.user_id, 'open', now() - interval '4 hours'
from generate_series(11, 14) n
join public.employee_records employee on employee.user_id = ('13360000-0000-4000-8000-0000000000' || n)::uuid;
insert into public.time_segments (
  organization_id, session_id, employee_record_id, kind, allocation_kind, started_at, start_source
)
select session.organization_id, session.id, session.employee_record_id, 'work', 'unallocated',
  session.started_at, 'employee'
from public.time_sessions session where session.organization_id = '13360000-0000-4000-8000-000000000001';
set local session_replication_role = origin;

-- Stores the rule in force now and its versions, each a mode and how long ago it began.
create function pg_temp.rule(p_mode text, p_versions jsonb) returns void language sql as $$
  insert into public.organization_settings (organization_id, break_mode, break_policy_history)
  select '13360000-0000-4000-8000-000000000001', p_mode::public.time_tracking_break_mode, coalesce(jsonb_agg(
    jsonb_build_object('breakMode', version ->> 0, 'autoBreakThresholdMinutes', 360, 'autoBreakDurationMinutes', 30,
      'effectiveFrom', now() - (version ->> 1)::interval)), '[]'::jsonb)
  from jsonb_array_elements(p_versions) version
  on conflict (organization_id) do update
  set break_mode = excluded.break_mode, break_policy_history = excluded.break_policy_history;
$$;
-- The answer to a break start, or its refusal; with how long ago a phone without signal captured it.
create function pg_temp.break_start(p_worker integer, p_captured_ago interval default null) returns text
language plpgsql as $$
begin
  return public.transition_time_activity(
    p_organization_id => '13360000-0000-4000-8000-000000000001',
    p_actor_id => ('13360000-0000-4000-8000-0000000000' || p_worker)::uuid,
    p_operation_id => gen_random_uuid(), p_request_hash => repeat('d', 64), p_action => 'switch',
    p_expected_session_id => pg_temp.session_of(p_worker), p_expected_version => 1,
    p_segment_kind => 'break', p_allocation_kind => 'none',
    p_captured_at => now() - p_captured_ago,
    p_sent_at => case when p_captured_ago is not null then clock_timestamp() end
  ) ->> 'outcome';
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: % instead of %', p_what, coalesce(p_actual, 'nothing'), coalesce(p_expected, 'nothing'); end if;
end;
$$;

do $$
declare
  c_refused constant text := 'time_transition_break_mode_automatic';
begin
  perform pg_temp.rule('automatic', '[["manual", "90 days"], ["automatic", "1 hour"]]');
  perform pg_temp.expect('a break captured under the manual rule, sent after the change',
    pg_temp.break_start(11, '2 hours'), 'active');
  perform pg_temp.expect('the start of that break', (
    select (started_at = now() - interval '2 hours')::text from public.time_segments
    where session_id = pg_temp.session_of(11) and kind = 'break'
  ), 'true');
  perform pg_temp.expect('a break captured under the automatic rule',
    pg_temp.break_start(12, '30 minutes'), c_refused);
  perform pg_temp.expect('a tap with signal under the automatic rule', pg_temp.break_start(12), c_refused);
  perform pg_temp.expect('a break captured 25 hours ago under the manual rule',
    pg_temp.break_start(12, '25 hours'), 'time_transition_correction_required');

  perform pg_temp.rule('manual', '[["manual", "90 days"], ["automatic", "1 hour"], ["manual", "10 minutes"]]');
  perform pg_temp.expect('a break captured under the automatic rule, sent under a manual one',
    pg_temp.break_start(12, '30 minutes'), c_refused);
  perform pg_temp.expect('a tap with signal under the manual rule', pg_temp.break_start(13), 'active');

  perform pg_temp.rule('automatic', '[]');
  perform pg_temp.expect('a captured break without a recorded version', pg_temp.break_start(14, '2 hours'), c_refused);

  if (select count(*) from public.time_segments where session_id in (pg_temp.session_of(12), pg_temp.session_of(14))) <> 2
  then raise exception 'a refused break start wrote time'; end if;
end;
$$;

rollback;
