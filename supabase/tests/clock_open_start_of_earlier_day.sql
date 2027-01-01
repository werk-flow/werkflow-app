\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
set local role postgres;

-- werk-flow/werkflow-planning#1393: a start without an end, in the older entries, runs only on its own
-- Berlin day.
-- 1. A start of yesterday, approved or waiting, never stops the clock: the person starts, switches and
--    ends, in the same organization and in another one.
-- 2. A start of today runs: a new start is refused, the clock goes on from it or ends it, and the
--    person's other organization refuses a start.
-- 3. A clock left open since yesterday neither goes on from yesterday's start nor ends it.
-- 4. A start captured without signal compares with the day it was captured on.
-- 5. Only entries up to now count, in the same order as the person's clock.

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('13930000-0000-4000-8000-0000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'earlier-start-' || n || '@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Erika","last_name":"Beispiel"}'::jsonb, now(), now()
from generate_series(10, 32) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('13930000-0000-4000-8000-000000000001', 'Beispiel Haustechnik', '13930000-0000-4000-8000-000000000010', 'EARLIERST1'),
  ('13930000-0000-4000-8000-000000000002', 'Andere Haustechnik', '13930000-0000-4000-8000-000000000010', 'EARLIERST2');
insert into public.organization_members (organization_id, user_id, role)
select ('13930000-0000-4000-8000-00000000000' || organization)::uuid,
  ('13930000-0000-4000-8000-0000000000' || n)::uuid, 'employee'
from generate_series(1, 2) organization, generate_series(11, 32) n;

create function pg_temp.day_start(p_at timestamptz) returns timestamptz language sql as $$
  select date_trunc('day', p_at at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
$$;
-- A start the person added by hand, without its end.
create function pg_temp.open_start(
  p_worker integer, p_at timestamptz, p_status text default 'approved', p_organization integer default 1
) returns void language sql as $$
  insert into public.time_entries (organization_id, user_id, entry_type, timestamp, is_manual, status)
  values (('13930000-0000-4000-8000-00000000000' || p_organization)::uuid,
    ('13930000-0000-4000-8000-0000000000' || p_worker)::uuid, 'clock_in', p_at, true,
    p_status::public.time_entry_status);
$$;
-- What the clock of the first organization sends, for the session that runs there.
create function pg_temp.clock(
  p_worker integer, p_action text, p_kind text default null, p_captured_at timestamptz default null
) returns jsonb language plpgsql as $$
declare
  v_session public.time_sessions%rowtype;
begin
  select * into v_session from public.time_sessions
  where user_id = ('13930000-0000-4000-8000-0000000000' || p_worker)::uuid and ended_at is null;
  return public.transition_time_activity(
    p_organization_id => '13930000-0000-4000-8000-000000000001',
    p_actor_id => ('13930000-0000-4000-8000-0000000000' || p_worker)::uuid,
    p_operation_id => gen_random_uuid(), p_request_hash => repeat('c', 64),
    p_action => p_action::public.time_operation_kind,
    p_expected_session_id => v_session.id, p_expected_version => v_session.version,
    p_segment_kind => p_kind::public.time_segment_kind,
    p_allocation_kind => (case p_kind when 'work' then 'unallocated' when 'standby' then 'none' end)::public.time_allocation_kind,
    p_standby_context => (case p_kind when 'standby' then 'unspecified' end)::public.time_standby_context,
    p_captured_at => p_captured_at, p_sent_at => case when p_captured_at is not null then now() end
  );
end;
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: % instead of %', p_what, coalesce(p_actual, 'nothing'), coalesce(p_expected, 'nothing'); end if;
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

-- 1. Yesterday's start. A switch and an end that still counted it as running would ask for a recovery.
do $$
declare
  v_yesterday timestamptz := pg_temp.day_start(now()) - interval '5 hours';
begin
  perform pg_temp.open_start(11, v_yesterday);
  perform pg_temp.open_start(12, v_yesterday, 'pending');
  perform pg_temp.open_start(13, v_yesterday, 'approved', 2);
  perform pg_temp.open_start(14, v_yesterday, 'pending', 2);
  for worker in 11..14 loop
    perform pg_temp.expect('the start of ' || worker, pg_temp.clock(worker, 'start', 'work') ->> 'outcome', 'active');
    perform pg_temp.expect('the switch of ' || worker, pg_temp.clock(worker, 'switch', 'standby') ->> 'outcome', 'active');
    perform pg_temp.expect('the end of ' || worker, pg_temp.clock(worker, 'end') ->> 'outcome', 'ended');
  end loop;
end;
$$;

-- 2. Today's start.
do $$
declare
  v_today timestamptz := greatest(pg_temp.day_start(now()), now() - interval '1 hour');
begin
  perform pg_temp.open_start(15, v_today);
  perform pg_temp.open_start(16, v_today, 'pending');
  perform pg_temp.open_start(17, v_today, 'approved', 2);
  perform pg_temp.expect('a second start',
    pg_temp.refusal($call$select pg_temp.clock(15, 'start', 'work')$call$), 'time_transition_legacy_open');
  perform pg_temp.expect('a second start while the first waits',
    pg_temp.refusal($call$select pg_temp.clock(16, 'start', 'work')$call$), 'time_transition_legacy_open');
  perform pg_temp.expect('a start while the other organization''s runs',
    pg_temp.refusal($call$select pg_temp.clock(17, 'start', 'work')$call$), 'time_transition_working_other_org');
  perform pg_temp.expect('the clock goes on from the start',
    pg_temp.clock(15, 'continue_legacy', 'work') ->> 'legacyBridged', 'true');
  perform pg_temp.expect('the clock ends the start', pg_temp.clock(16, 'end_legacy') ->> 'outcome', 'ended');
end;
$$;

-- 3. The day changed while the clock was open.
do $$
begin
  perform pg_temp.open_start(18, pg_temp.day_start(now()) - interval '5 hours');
  perform pg_temp.expect('going on from yesterday''s start',
    pg_temp.refusal($call$select pg_temp.clock(18, 'continue_legacy', 'work')$call$), 'time_transition_legacy_state_changed');
  perform pg_temp.expect('ending yesterday''s start',
    pg_temp.refusal($call$select pg_temp.clock(18, 'end_legacy')$call$), 'time_transition_legacy_state_changed');
end;
$$;

-- 4. Captured at the end of yesterday, or in today's first seconds when yesterday's end is more than the
--    24 hours ago in which the server accepts it.
do $$
declare
  v_captured timestamptz := greatest(
    pg_temp.day_start(now()) - interval '1 minute', now() - interval '23 hours 59 minutes');
  v_same_day timestamptz := greatest(pg_temp.day_start(v_captured), v_captured - interval '1 hour');
  v_day_before timestamptz := pg_temp.day_start(v_captured) - interval '5 hours';
begin
  perform pg_temp.open_start(19, v_same_day);
  perform pg_temp.open_start(20, v_same_day, 'approved', 2);
  perform pg_temp.open_start(21, v_day_before);
  perform pg_temp.expect('a start captured on the day of the first',
    pg_temp.refusal(format($call$select pg_temp.clock(19, 'start', 'work', %L)$call$, v_captured)),
    'time_transition_legacy_open');
  perform pg_temp.expect('a start captured on the day of the other organization''s',
    pg_temp.refusal(format($call$select pg_temp.clock(20, 'start', 'work', %L)$call$, v_captured)),
    'time_transition_working_other_org');
  perform pg_temp.expect('a start captured the day after',
    pg_temp.clock(21, 'start', 'work', v_captured) ->> 'outcome', 'active');
  perform pg_temp.expect('it starts at the captured time', (
    select (started_at = v_captured)::text from public.time_sessions
    where user_id = '13930000-0000-4000-8000-000000000021'
  ), 'true');
end;
$$;

-- 5. The clock starts in organization 1. Run each pair of entries there and in organization 2.
-- The start is at Berlin midnight, the past end at transaction start, and the future end at
-- the last microsecond before the next Berlin midnight, even on a day the clocks change.
do $$
declare
  v_start timestamptz := pg_temp.day_start(now());
  v_later timestamptz := ((v_start at time zone 'Europe/Berlin' + interval '1 day') at time zone 'Europe/Berlin')
    - interval '1 microsecond';
  v_worker integer := 21;
  v_open text;
  v_pair record;
  v_actual text;
begin
  for org in 1..2 loop
    v_open := case org when 1 then 'time_transition_legacy_open' else 'time_transition_working_other_org' end;
    for v_pair in select * from (values
      ('future end', 'clock_out', v_later, 'clock_in', v_start, true),
      ('past end', 'clock_out', now(), 'clock_in', v_start, false),
      ('break end saved last', 'break_end', now(), 'clock_out', now(), false),
      ('clock-out saved last', 'clock_out', now(), 'break_end', now(), false),
      ('restart at clock-out', 'clock_out', now(), 'clock_in', now(), true)
    ) as pairs(label, saved_last, last_at, saved_first, first_at, still_open) loop
      v_worker := v_worker + 1;
      insert into public.time_entries (organization_id, user_id, entry_type, timestamp, created_at, is_manual, status)
      select ('13930000-0000-4000-8000-00000000000' || org)::uuid,
        ('13930000-0000-4000-8000-0000000000' || v_worker)::uuid, kind, at_time, saved, true, 'approved'
      from (values
        (v_pair.saved_first, v_pair.first_at, now() - interval '1 second'),
        (v_pair.saved_last, v_pair.last_at, now())
      ) as entries(kind, at_time, saved);
      begin
        v_actual := pg_temp.clock(v_worker, 'start', 'work') ->> 'outcome';
      exception when raise_exception then
        v_actual := sqlerrm;
      end;
      perform pg_temp.expect(v_pair.label || ' in organization ' || org, v_actual,
        case when v_pair.still_open then v_open else 'active' end);
    end loop;
  end loop;

  -- A delayed tap still compares with every later entry, including one after receipt.
  perform pg_temp.open_start(32, v_later);
  perform pg_temp.expect('a captured start before a future entry',
    pg_temp.refusal($call$select pg_temp.clock(32, 'start', 'work', now())$call$),
    'time_transition_captured_out_of_order');
end;
$$;

rollback;
