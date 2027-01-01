-- The action decides overlap. Postgres must refuse the whole submission
-- if any write changed the revision of the day the action checked.
begin;
insert into auth.users (id, email, raw_user_meta_data)
select ('15330000-0000-4000-8000-00000000000' || n)::uuid, 'manual-save-' || n || '@example.test',
  '{"first_name":"Erika","last_name":"Beispiel"}'
from generate_series(1, 3) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('15330000-0000-4000-8000-000000000010', 'Manuelle Zeit', '15330000-0000-4000-8000-000000000001', 'MANZEIT'),
  ('15330000-0000-4000-8000-000000000020', 'Andere Firma', '15330000-0000-4000-8000-000000000003', 'FREMZEIT');
insert into public.organization_members (organization_id, user_id, role)
values ('15330000-0000-4000-8000-000000000010', '15330000-0000-4000-8000-000000000002', 'employee');

set local role service_role;
do $$
declare
  v_org constant uuid := '15330000-0000-4000-8000-000000000010';
  v_admin constant uuid := '15330000-0000-4000-8000-000000000001';
  v_person constant uuid := '15330000-0000-4000-8000-000000000002';
  v_foreign constant uuid := '15330000-0000-4000-8000-000000000003';
  v_pair constant jsonb := '[{"entry_type":"clock_in","timestamp":"2026-10-25T02:15:00+02:00"},
                             {"entry_type":"clock_out","timestamp":"2026-10-25T02:15:00+01:00"}]';
  v_revision bigint;
  v_count int;
begin
  if has_function_privilege('anon', 'public.insert_manual_time_entries'::regproc, 'execute')
    or has_function_privilege('authenticated', 'public.insert_manual_time_entries'::regproc, 'execute')
  then raise exception 'a browser can write manual time directly'; end if;

  begin
    perform public.insert_manual_time_entries(v_admin, 'admin', v_org, v_foreign, 0, v_pair, 'approved');
    raise exception 'the office entered time for another organization';
  exception when others then
    if sqlerrm <> 'target_not_a_member' then raise; end if;
  end;
  begin
    perform public.insert_manual_time_entries(v_person, 'employee', v_org, v_admin, 0, v_pair, 'approved');
    raise exception 'an employee entered time for the office';
  exception when others then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;

  select count(*) into v_count from public.insert_manual_time_entries(
    v_person, 'employee', v_org, v_person, 0, v_pair, 'pending'
  ) saved where saved.status = 'pending' and saved.reviewed_by is null and saved.reviewed_at is null;
  if v_count is distinct from 2 or (
    select max(timestamp) - min(timestamp) from public.time_entries where organization_id = v_org
  ) is distinct from interval '1 hour' then raise exception 'the repeated autumn hour lost time or approval'; end if;

  begin
    perform public.insert_manual_time_entries(v_admin, 'admin', v_org, v_person, 0, v_pair, 'approved');
    raise exception 'a second save of the same hours used a stale day';
  exception when others then
    if sqlerrm <> 'timeline_changed' then raise; end if;
  end;

  select revision into v_revision from public.time_timeline_revisions where organization_id = v_org;
  begin
    perform public.insert_manual_time_entries(v_admin, 'admin', v_org, v_person, v_revision,
      '[{"entry_type":"clock_in","timestamp":"2026-10-26T08:00:00+01:00"},{"entry_type":"clock_out"}]', 'approved');
    raise exception 'a submission without its end timestamp succeeded';
  exception when not_null_violation then
    if (select count(*) from public.time_entries where organization_id = v_org) <> 2 then
      raise exception 'a refused second row left a start behind';
    end if;
  end;

  select count(*) into v_count from public.insert_manual_time_entries(v_admin, 'admin', v_org, v_person,
    v_revision, '[{"entry_type":"clock_in","timestamp":"2026-10-26T08:00:00+01:00"}]', 'approved') saved
    where saved.reviewed_by = v_admin and saved.reviewed_at is not null and saved.status = 'approved';
  if v_count is distinct from 1 then raise exception 'the office save lost its reviewer'; end if;
end;
$$;

-- One open start per person over all organizations. The person works at the other company too, and
-- each case sets what is recorded there.
reset role;
insert into public.organization_members (organization_id, user_id, role)
values ('15330000-0000-4000-8000-000000000020', '15330000-0000-4000-8000-000000000002', 'employee');
create function pg_temp.berlin(p_day integer, p_time text) returns timestamptz language sql as $$
  select ((now() at time zone 'Europe/Berlin')::date + p_day + p_time::time) at time zone 'Europe/Berlin'
$$;
-- The answer to a submission of the office, undone again.
create function pg_temp.answer(p_start timestamptz, p_end timestamptz default null) returns text language plpgsql as $$
declare
  v_entries jsonb := jsonb_build_array(jsonb_build_object('entry_type', 'clock_in', 'timestamp', p_start));
  v_revision bigint;
begin
  if p_end is not null then
    v_entries := v_entries || jsonb_build_object('entry_type', 'clock_out', 'timestamp', p_end);
  end if;
  select revision into v_revision from public.time_timeline_revisions
  where organization_id = '15330000-0000-4000-8000-000000000010';
  perform public.insert_manual_time_entries('15330000-0000-4000-8000-000000000001', 'admin',
    '15330000-0000-4000-8000-000000000010', '15330000-0000-4000-8000-000000000002', v_revision, v_entries, 'approved');
  raise exception 'saved';
exception when others then
  return sqlerrm;
end;
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: % instead of %', p_what, coalesce(p_actual, 'nothing'), p_expected;
  end if;
end;
$$;
-- Every entry of this transaction has the same created_at. Ascending ids make the one recorded last
-- also the newest, so an order that ignores the entry's type gives the wrong answer every time.
create temporary sequence recorded_entry;
create function pg_temp.record(p_organization integer, p_type text, p_at timestamptz, p_status text default 'approved')
returns void language sql as $$
  insert into public.time_entries (id, organization_id, user_id, entry_type, timestamp, is_manual, status)
  values (('15330000-0000-4000-9000-' || lpad(nextval('pg_temp.recorded_entry')::text, 12, '0'))::uuid,
    ('15330000-0000-4000-8000-0000000000' || p_organization)::uuid,
    '15330000-0000-4000-8000-000000000002', p_type, p_at, true, p_status::public.time_entry_status)
$$;

do $$
declare
  v_refused constant text := 'working_in_other_org';
begin
  perform pg_temp.record(20, 'clock_in', pg_temp.berlin(-3, '07:00'));
  perform pg_temp.expect('an open start on the day of an open start elsewhere',
    pg_temp.answer(pg_temp.berlin(-3, '08:00')), v_refused);
  perform pg_temp.expect('a complete pair beside an open start elsewhere',
    pg_temp.answer(pg_temp.berlin(-3, '08:00'), pg_temp.berlin(-3, '09:00')), 'saved');
  perform pg_temp.expect('an open start on another day', pg_temp.answer(pg_temp.berlin(-2, '08:00')), 'saved');

  perform pg_temp.record(10, 'clock_out', pg_temp.berlin(-3, '24:00'));
  perform pg_temp.expect('a start that an end at midnight closes',
    pg_temp.answer(pg_temp.berlin(-3, '08:00')), 'saved');

  perform pg_temp.record(20, 'clock_in', pg_temp.berlin(-5, '07:00'), 'rejected');
  perform pg_temp.expect('an open start beside a rejected one', pg_temp.answer(pg_temp.berlin(-5, '08:00')), 'saved');
  perform pg_temp.record(20, 'clock_in', pg_temp.berlin(-6, '07:00'));
  perform pg_temp.record(20, 'clock_out', pg_temp.berlin(-6, '12:00'));
  perform pg_temp.expect('an open start after the end elsewhere', pg_temp.answer(pg_temp.berlin(-6, '13:00')), 'saved');
  -- The start of the next block counts after the end at the same minute, in whatever order they were saved.
  perform pg_temp.record(20, 'clock_in', pg_temp.berlin(-8, '12:00'));
  perform pg_temp.record(20, 'clock_out', pg_temp.berlin(-8, '12:00'));
  perform pg_temp.expect('an open start beside a start at the minute of an end elsewhere',
    pg_temp.answer(pg_temp.berlin(-8, '13:00')), v_refused);
  perform pg_temp.record(20, 'clock_out', pg_temp.berlin(-9, '12:00'));
  perform pg_temp.record(20, 'break_end', pg_temp.berlin(-9, '12:00'));
  perform pg_temp.expect('an open start after a day and its break that ended in one minute elsewhere',
    pg_temp.answer(pg_temp.berlin(-9, '13:00')), 'saved');
  perform pg_temp.record(20, 'break_end', pg_temp.berlin(-7, '00:00'));
  perform pg_temp.expect('a break that ended elsewhere at midnight',
    pg_temp.answer(pg_temp.berlin(-7, '08:00')), 'saved');
  perform pg_temp.record(20, 'clock_in', pg_temp.berlin(-12, '16:00'));
  perform pg_temp.record(20, 'break_end', pg_temp.berlin(-12, '24:00'));
  perform pg_temp.expect('an open start on a day whose break elsewhere ended at the next midnight',
    pg_temp.answer(pg_temp.berlin(-12, '08:00')), v_refused);
  perform pg_temp.record(20, 'clock_out', pg_temp.berlin(-12, '24:00'));
  perform pg_temp.record(20, 'clock_in', pg_temp.berlin(-11, '00:00'));
  perform pg_temp.expect('an open start on a day that ended elsewhere at the next midnight',
    pg_temp.answer(pg_temp.berlin(-12, '08:00')), 'saved');

  -- A clock that runs elsewhere blocks a start on any day, until now and not after it.
  perform public.transition_time_activity(
    p_organization_id => '15330000-0000-4000-8000-000000000020',
    p_actor_id => '15330000-0000-4000-8000-000000000002',
    p_operation_id => gen_random_uuid(), p_request_hash => repeat('a', 64), p_action => 'start',
    p_segment_kind => 'work', p_allocation_kind => 'unallocated');
  perform pg_temp.expect('an open start beside a running clock elsewhere',
    pg_temp.answer(pg_temp.berlin(-10, '08:00')), v_refused);
  perform pg_temp.expect('a pair that still runs beside a running clock elsewhere',
    pg_temp.answer(now(), now() + interval '1 minute'), v_refused);
  perform pg_temp.expect('a future pair beside a running clock elsewhere',
    pg_temp.answer(pg_temp.berlin(1, '08:00'), pg_temp.berlin(1, '09:00')), 'saved');
end;
$$;
rollback;
