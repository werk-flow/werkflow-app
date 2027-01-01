begin;

-- What a clock-in does to the state of its job (werk-flow/werkflow-planning#1548). The time is
-- recorded in every case the clock accepts. A clock-in from before the job was interrupted leaves it
-- interrupted, so „Besuch prüfen“ stays in Aufgaben; one after it resumes the job. An interruption
-- counts from when it happened: a visit report from its capture, any other from its event.
-- An open blocker refuses only a clock-in that would start or resume the job.
-- Case n has its own job, visit and worker; the colleague is assigned to every job.
create function pg_temp.id(p_case integer, p_part text) returns uuid language sql as $$
  select ('15480000-0000-4000-8000-0000' || lpad(p_part, 4, '0') || lpad(p_case::text, 4, '0'))::uuid;
$$;
create function pg_temp.org() returns uuid language sql as $$ select pg_temp.id(0, 'a'); $$;
create function pg_temp.admin() returns uuid language sql as $$ select pg_temp.id(0, 'b'); $$;
create function pg_temp.colleague() returns uuid language sql as $$ select pg_temp.id(0, 'c'); $$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'late-clock-in-' || person.id || '@example.test', '', now(), '{}'::jsonb,
  '{"first_name":"Erika","last_name":"Beispiel"}'::jsonb, now(), now()
from (
  select pg_temp.admin() as id union all select pg_temp.colleague()
  union all select pg_temp.id(n, 'd') from generate_series(1, 22) n
) person;
insert into public.organizations (id, name, admin_id, unique_code)
values (pg_temp.org(), 'Beispiel Haustechnik', pg_temp.admin(), 'LATECLK1');
insert into public.organization_members (organization_id, user_id, role)
select pg_temp.org(), pg_temp.colleague(), 'employee'::public.org_role
union all select pg_temp.org(), pg_temp.id(n, 'd'), 'employee'::public.org_role from generate_series(1, 22) n;
insert into public.jobs (id, organization_id, title, job_number, created_by)
select pg_temp.id(n, 'e'), pg_temp.org(), 'Heizkörper tauschen', 'LATECLK-' || n, pg_temp.admin()
from generate_series(1, 22) n;
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select pg_temp.org(), pg_temp.id(n, 'e'), person, pg_temp.admin()
from generate_series(1, 22) n, unnest(array[pg_temp.id(n, 'd'), pg_temp.colleague()]) person;

create function pg_temp.move_job(p_case integer, p_states public.work_execution_state[]) returns void
language plpgsql as $$
declare
  v_state public.work_execution_state;
begin
  foreach v_state in array p_states loop
    perform public.transition_work_execution(
      p_organization_id => pg_temp.org(), p_actor_id => pg_temp.admin(), p_target_type => 'job',
      p_target_id => pg_temp.id(p_case, 'e'),
      p_expected_version => (select execution_version from public.jobs where id = pg_temp.id(p_case, 'e')),
      p_to_state => v_state, p_reason => 'Entscheidung des Büros');
  end loop;
end;
$$;
create function pg_temp.report(p_case integer, p_captured_ago interval, p_actor uuid default pg_temp.colleague())
returns void language sql as $$
  select public.record_job_visit_outcome(pg_temp.org(), p_actor, gen_random_uuid(), pg_temp.id(p_case, 'e'),
    'partial', 'Zweiter Heizkörper fehlt noch', null, null, now() - p_captured_ago);
$$;
create function pg_temp.block(p_case integer) returns void language sql as $$
  select public.upsert_work_blocker(
    p_organization_id => pg_temp.org(), p_blocker_id => null, p_expected_version => null,
    p_job_id => pg_temp.id(p_case, 'e'), p_project_id => null, p_instruction_item_id => null,
    p_kind => 'blocker', p_reason => 'site_access', p_details => 'Schlüssel fehlt.',
    p_responsible_employee_record_id => (select id from public.employee_records
      where organization_id = pg_temp.org() and user_id = pg_temp.id(p_case, 'd')),
    p_next_review_date => (now() at time zone 'Europe/Berlin')::date, p_actor_id => pg_temp.admin());
$$;
create function pg_temp.park(p_case integer, p_ago interval) returns void language plpgsql as $$
declare
  v_blocker uuid;
begin
  v_blocker := public.park_work_target(pg_temp.org(), pg_temp.admin(), 'job', pg_temp.id(p_case, 'e'),
    (select execution_version from public.jobs where id = pg_temp.id(p_case, 'e')), 'material', null,
    (select id from public.employee_records where organization_id = pg_temp.org() and user_id = pg_temp.id(p_case, 'd')),
    (now() at time zone 'Europe/Berlin')::date);
  set local session_replication_role = replica;
  update public.work_blockers set created_at = now() - p_ago where id = v_blocker;
  set local session_replication_role = origin;
end;
$$;
-- The answer to a clock action of the case's worker, or its refusal, then the job's state and version.
-- Without `p_captured_ago` it is a tap with signal, else a phone captured it that long ago.
create function pg_temp.clock(
  p_case integer, p_captured_ago interval default null, p_kind public.time_segment_kind default 'work'
) returns text language plpgsql as $$
declare
  v_session public.time_sessions%rowtype;
  v_answer text;
begin
  select * into v_session from public.time_sessions
  where organization_id = pg_temp.org() and user_id = pg_temp.id(p_case, 'd') and ended_at is null;
  begin
    v_answer := public.transition_time_activity(
      p_organization_id => pg_temp.org(), p_actor_id => pg_temp.id(p_case, 'd'),
      p_operation_id => gen_random_uuid(), p_request_hash => repeat('a', 64),
      p_action => (case when v_session.id is null then 'start'
        when v_session.status = 'recovery_required' then 'recover_continue' else 'switch' end)::public.time_operation_kind,
      p_acknowledge_long => v_session.status is not distinct from 'recovery_required',
      p_expected_session_id => v_session.id, p_expected_version => v_session.version, p_segment_kind => p_kind,
      p_allocation_kind => (case when p_kind = 'break' then 'none' else 'job' end)::public.time_allocation_kind,
      p_job_id => case when p_kind <> 'break' then pg_temp.id(p_case, 'e') end,
      p_travel_route => case when p_kind = 'travel' then 'company_to_site'::public.time_travel_route end,
      p_travel_role => case when p_kind = 'travel' then 'driver'::public.time_travel_role end,
      p_captured_at => now() - p_captured_ago,
      p_sent_at => case when p_captured_ago is not null then clock_timestamp() end
    ) ->> 'outcome';
  exception when raise_exception then v_answer := sqlerrm;
  end;
  return (select v_answer || ', ' || coalesce(execution_state::text, 'not_started') || ' ' || execution_version
    from public.jobs where id = pg_temp.id(p_case, 'e'));
end;
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: got %, expected %', p_what, coalesce(p_actual, 'nothing'), p_expected; end if;
end;
$$;
-- The job's „Besuch prüfen“ entries the office still has to look at.
create function pg_temp.reviews(p_case integer) returns text language plpgsql as $$
begin
  set constraints all immediate;
  set constraints all deferred;
  return (select count(*) from app_private.open_visit_reviews where job_id = pg_temp.id(p_case, 'e'));
end;
$$;

do $$
begin
  -- A colleague's teilweise arrives before the clock-in from an hour earlier.
  perform pg_temp.move_job(1, '{in_progress}');
  perform pg_temp.report(1, '0');
  perform pg_temp.expect('the open review of a teilweise', pg_temp.reviews(1), '1');
  perform pg_temp.expect('a clock-in from before a colleague''s teilweise', pg_temp.clock(1, '1 hour'),
    'active, interrupted 2');
  perform pg_temp.expect('the review after a clock-in from before the teilweise', pg_temp.reviews(1), '1');
  if (select count(*) from public.time_segments where job_id = pg_temp.id(1, 'e') and ended_at is null
      and started_at = now() - interval '1 hour') is distinct from 1
  then raise exception 'a clock-in that leaves the job interrupted must still record its time'; end if;
  perform pg_temp.move_job(2, '{in_progress,interrupted}');
  perform pg_temp.expect('a clock-in from before the office interrupted the job', pg_temp.clock(2, '1 hour'),
    'active, interrupted 2');

  -- After the interruption the clock resumes the job, also in its transaction.
  perform pg_temp.move_job(3, '{in_progress}');
  perform pg_temp.report(3, '0');
  perform pg_temp.expect('a clock-in with signal after a teilweise', pg_temp.clock(3), 'active, in_progress 3');
  perform pg_temp.expect('the review after the job resumed', pg_temp.reviews(3), '0');
  perform pg_temp.move_job(4, '{in_progress,interrupted}');
  perform pg_temp.expect('a clock-in with signal after the office interrupted the job', pg_temp.clock(4),
    'active, in_progress 3');

  -- A report interrupts from its capture, not from its arrival.
  perform pg_temp.move_job(5, '{in_progress}');
  perform pg_temp.report(5, '2 hours', pg_temp.id(5, 'd'));
  perform pg_temp.expect('a clock-in after the own teilweise, both captured without signal',
    pg_temp.clock(5, '1 hour'), 'active, in_progress 3');
  perform pg_temp.move_job(6, '{in_progress}');
  perform pg_temp.report(6, '2 hours');
  perform pg_temp.report(6, '30 minutes');
  perform pg_temp.expect('a clock-in between two reports on one version', pg_temp.clock(6, '1 hour'),
    'active, interrupted 2');

  -- The end of a break follows the same rule.
  perform pg_temp.move_job(7, '{in_progress}');
  perform pg_temp.clock(7, '3 hours');
  perform pg_temp.clock(7, '2 hours', 'break');
  perform pg_temp.report(7, '90 minutes');
  perform pg_temp.expect('a break end after a report during that break', pg_temp.clock(7, '1 hour'),
    'active, in_progress 3');
  perform pg_temp.move_job(8, '{in_progress}');
  perform pg_temp.clock(8, '3 hours');
  perform pg_temp.clock(8, '2 hours', 'break');
  perform pg_temp.report(8, '30 minutes');
  perform pg_temp.expect('a break end from before a report', pg_temp.clock(8, '1 hour'), 'active, interrupted 2');

  -- Work that never started starts, whenever the office last changed it; finished work takes no time.
  perform pg_temp.move_job(9, '{cancelled,not_started}');
  perform pg_temp.expect('a clock-in on restored work from before the restore', pg_temp.clock(9, '1 hour'),
    'active, in_progress 3');
  perform pg_temp.move_job(10, '{in_progress,execution_complete}');
  perform pg_temp.expect('a clock-in from before the job was completed', pg_temp.clock(10, '1 hour'),
    'time_transition_job_unavailable, execution_complete 2');

  -- An open blocker.
  perform pg_temp.move_job(11, '{in_progress}');
  perform pg_temp.block(11);
  perform pg_temp.expect('a clock-in on running work with an open blocker', pg_temp.clock(11), 'active, in_progress 1');
  perform pg_temp.block(12);
  perform pg_temp.expect('a clock-in that would start blocked work', pg_temp.clock(12),
    'work_transition_start_blocked, not_started 0');
  perform pg_temp.move_job(13, '{in_progress,interrupted}');
  perform pg_temp.block(13);
  perform pg_temp.expect('a clock-in that would resume blocked work', pg_temp.clock(13),
    'work_transition_start_blocked, interrupted 2');
  perform pg_temp.expect('a clock-in on blocked work from before its interruption', pg_temp.clock(13, '1 hour'),
    'active, interrupted 2');

  perform pg_temp.move_job(14, '{in_progress,interrupted}');
end $$;

-- The office interrupted job 14 half an hour ago; a report from two hours ago arrives after that.
set local session_replication_role = replica;
update public.work_execution_events set created_at = now() - interval '30 minutes'
where job_id = pg_temp.id(14, 'e');
set local session_replication_role = origin;
do $$
begin
  perform pg_temp.report(14, '2 hours');
  perform pg_temp.expect('a clock-in from before the office interrupted a job with an older report',
    pg_temp.clock(14, '1 hour'), 'active, interrupted 2');
end $$;

-- A switch or recovery with the same selection can return without inserting a segment.
do $$
declare
  v_session public.time_sessions%rowtype;
begin
  perform pg_temp.expect('start before parking', pg_temp.clock(15, '2 hours'), 'active, in_progress 1');
  perform pg_temp.park(15, '1 hour');
  select * into strict v_session from public.time_sessions where user_id = pg_temp.id(15, 'd');
  perform pg_temp.expect('same selection on a parked job', pg_temp.clock(15),
    'time_transition_job_unavailable, in_progress 1');
  if (select s from public.time_sessions s where s.id = v_session.id) is distinct from v_session
  then raise exception 'refused switch changed the session'; end if;

  set local session_replication_role = replica;
  update public.time_sessions set started_at = now() - interval '25 hours' where id = v_session.id;
  set local session_replication_role = origin;
  perform pg_temp.expect('long session needs recovery', pg_temp.clock(15), 'recovery_required, in_progress 1');
  select * into strict v_session from public.time_sessions where user_id = pg_temp.id(15, 'd');
  perform pg_temp.expect('recover the same selection on a parked job', pg_temp.clock(15),
    'time_transition_job_unavailable, in_progress 1');
  if (select s from public.time_sessions s where s.id = v_session.id) is distinct from v_session
  then raise exception 'refused recovery changed the session'; end if;

  perform pg_temp.park(16, '1 hour');
  perform pg_temp.expect('clock-in with signal on a parked job', pg_temp.clock(16),
    'time_transition_job_unavailable, not_started 0');
  perform pg_temp.expect('clock-in captured after parking', pg_temp.clock(16, '30 minutes'),
    'time_transition_job_unavailable, not_started 0');
  perform pg_temp.expect('clock-in captured at parking', pg_temp.clock(16, '1 hour'),
    'time_transition_job_unavailable, not_started 0');
  -- An old parked job can lack its parking record, so nothing proves that the time came first.
  set local session_replication_role = replica;
  delete from public.work_blockers where job_id = pg_temp.id(16, 'e') and kind = 'parking';
  set local session_replication_role = origin;
  perform pg_temp.expect('captured clock-in without a parking record', pg_temp.clock(16, '2 hours'),
    'time_transition_job_unavailable, not_started 0');
  if exists (select 1 from public.time_sessions where user_id = pg_temp.id(16, 'd'))
  then raise exception 'refused clock-in left a session on a parked job'; end if;
end $$;

-- Only the current parking counts (werk-flow/werkflow-planning#1630).
do $$
begin
  perform pg_temp.move_job(17, '{in_progress}');
  perform pg_temp.park(17, '1 hour');
  perform pg_temp.expect('clock-in captured before parking running work', pg_temp.clock(17, '2 hours'),
    'active, in_progress 1');
  if (select count(*) from public.time_segments where job_id = pg_temp.id(17, 'e') and ended_at is null
      and started_at = now() - interval '2 hours') is distinct from 1
  then raise exception 'the parked job lost the captured start'; end if;

  perform pg_temp.park(18, '1 hour');
  perform pg_temp.expect('clock-in captured before parking work that never started', pg_temp.clock(18, '2 hours'),
    'active, not_started 0');
  perform pg_temp.park(19, '1 hour');
  perform pg_temp.expect('travel captured before parking', pg_temp.clock(19, '2 hours', 'travel'),
    'active, not_started 0');

  perform pg_temp.move_job(20, '{in_progress}');
  perform pg_temp.park(20, '1 hour');
  perform pg_temp.expect('work before the break', pg_temp.clock(20, '4 hours'), 'active, in_progress 1');
  perform pg_temp.expect('break on a parked job', pg_temp.clock(20, '3 hours', 'break'), 'active, in_progress 1');
  perform pg_temp.expect('break end captured after parking', pg_temp.clock(20, '30 minutes'),
    'time_transition_job_unavailable, in_progress 1');
  perform pg_temp.expect('break end captured before parking', pg_temp.clock(20, '2 hours'), 'active, in_progress 1');

  perform pg_temp.park(21, '3 hours');
  perform public.unpark_work_target(pg_temp.org(), pg_temp.admin(), 'job', pg_temp.id(21, 'e'), 1, 'Rescheduled');
  perform pg_temp.park(21, '1 hour');
  perform pg_temp.expect('call-out captured between two parkings', pg_temp.clock(21, '2 hours', 'callout'),
    'active, not_started 0');

  -- The interruption keeps the job parked, and its parking still decides which time is recorded.
  perform pg_temp.move_job(22, '{in_progress}');
  perform pg_temp.park(22, '1 hour');
  perform pg_temp.move_job(22, '{interrupted}');
  perform pg_temp.expect('clock-in captured after parking interrupted work', pg_temp.clock(22, '30 minutes'),
    'time_transition_job_unavailable, interrupted 2');
  perform pg_temp.expect('clock-in captured before parking interrupted work', pg_temp.clock(22, '2 hours'),
    'active, interrupted 2');
  if (select count(*) from public.jobs where id in (select pg_temp.id(n, 'e') from generate_series(17, 22) n)
      and status = 'geparkt') is distinct from 6
  then raise exception 'recording time from before parking took a job out of parking'; end if;
end $$;

rollback;
