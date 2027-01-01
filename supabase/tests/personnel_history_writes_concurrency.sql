-- Two corrections of one work schedule or one employment condition at the same time,
-- both over the values both people saw (migration
-- 20271222120203_save_the_shown_personnel_terms.sql, werk-flow/werkflow-planning#1539).
-- The second waits for the first one's row lock, then meets values nobody showed it:
-- it is refused and leaves no history row, and the first correction stays.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('terms_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('terms_race_first', 'dbname=postgres user=postgres');
select dblink_connect('terms_race_second', 'dbname=postgres user=postgres');

create temporary table terms_race_cleanup (statement text) on commit drop;
insert into terms_race_cleanup values
  ('delete from public.organizations where id = ''c3000000-0000-4000-8000-000000000110'''),
  ('delete from auth.users where id = ''c3000000-0000-4000-8000-000000000101''');
select dblink_exec('terms_race_setup', statement) from terms_race_cleanup;

select dblink_exec('terms_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('c3000000-0000-4000-8000-000000000101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'terms-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('c3000000-0000-4000-8000-000000000110', 'Haustechnik Sonnenberg Konditionen',
   'c3000000-0000-4000-8000-000000000101', 'TERMRACE');
  insert into public.employee_records (id, organization_id, employee_number, first_name, last_name) values
  ('c3000000-0000-4000-8000-000000000120', 'c3000000-0000-4000-8000-000000000110', 'MA-911', 'Max', 'Muster');
  insert into public.work_schedules (
    id, organization_id, employee_record_id, valid_from, monday_minutes, tuesday_minutes,
    wednesday_minutes, thursday_minutes, friday_minutes
  ) values
  ('c3000000-0000-4000-8000-000000000140', 'c3000000-0000-4000-8000-000000000110',
   'c3000000-0000-4000-8000-000000000120', '2026-01-01', 480, 480, 480, 480, 480);
  insert into public.employment_conditions (
    id, organization_id, employee_record_id, valid_from, employment_type, weekly_hours, vacation_days_per_year
  ) values
  ('c3000000-0000-4000-8000-000000000130', 'c3000000-0000-4000-8000-000000000110',
   'c3000000-0000-4000-8000-000000000120', '2026-01-01', 'vollzeit', 40, 30);
end $$
$setup$);
select dblink_exec('terms_race_first', 'set role service_role');
select dblink_exec('terms_race_second', 'set role service_role');

create temporary table terms_race_second_pid on commit drop as
select pid from dblink('terms_race_second', 'select pg_backend_pid()') as second(pid integer);

-- Runs the first correction without committing it, sends the second, commits the first
-- once the second waits for it, and answers the second one's error or null.
create function pg_temp.race(p_first text, p_second text) returns text language plpgsql as $$
declare
  v_pid integer := (select pid from terms_race_second_pid);
  v_error text;
begin
  perform dblink_exec('terms_race_first', 'begin');
  perform * from dblink('terms_race_first', p_first) as answer(done text);
  perform dblink_send_query('terms_race_second', p_second);
  -- The runner bounds the file, so no deadline of its own.
  while cardinality(pg_blocking_pids(v_pid)) = 0 and dblink_is_busy('terms_race_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_pid)) = 0 then
    raise exception 'the second correction never waited for the first one';
  end if;
  perform dblink_exec('terms_race_first', 'commit');
  perform * from dblink_get_result('terms_race_second', false) as answer(done text);
  v_error := nullif(dblink_error_message('terms_race_second'), 'OK');
  perform * from dblink_get_result('terms_race_second', false) as answer(done text);
  return v_error;
end;
$$;

-- One person shortens Friday, the other corrects only the note.
create function pg_temp.correct_schedule(p_friday integer, p_note text) returns text language sql as $$
  select format($correct$
    select public.update_shown_work_schedule('c3000000-0000-4000-8000-000000000101',
      'c3000000-0000-4000-8000-000000000110', 'c3000000-0000-4000-8000-000000000140',
      '{"valid_from": "2026-01-01", "day_minutes": [480, 480, 480, 480, 480, 0, 0], "note": null}',
      '2026-01-01', array[480, 480, 480, 480, %s, 0, 0], %L)::text
  $correct$, p_friday, p_note)
$$;
-- One person lowers the vacation days, the other corrects only the note.
create function pg_temp.correct_condition(p_vacation_days numeric, p_note text) returns text language sql as $$
  select format($correct$
    select public.update_shown_employment_condition('c3000000-0000-4000-8000-000000000101',
      'c3000000-0000-4000-8000-000000000110', 'c3000000-0000-4000-8000-000000000130',
      '{"valid_from": "2026-01-01", "employment_type": "vollzeit", "weekly_hours": 40, "vacation_days_per_year": 30, "note": null}',
      '2026-01-01', 'vollzeit', 40, %s, %L)::text
  $correct$, p_vacation_days, p_note)
$$;

do $$
declare
  v_error text;
  v_state text;
begin
  v_error := pg_temp.race(pg_temp.correct_schedule(360, null), pg_temp.correct_schedule(480, 'Notiz'));
  if v_error is null or v_error not like '%stale_version%' then
    raise exception 'a schedule correction beside another one answered: %', v_error;
  end if;
  v_error := pg_temp.race(pg_temp.correct_condition(28, null), pg_temp.correct_condition(30, 'Notiz'));
  if v_error is null or v_error not like '%stale_version%' then
    raise exception 'a condition correction beside another one answered: %', v_error;
  end if;
  select state into v_state from dblink('terms_race_setup', $read$
    select concat_ws(' ',
      (select concat_ws(' ', friday_minutes, coalesce(note, '-')) from public.work_schedules
        where id = 'c3000000-0000-4000-8000-000000000140'),
      (select concat_ws(' ', trunc(vacation_days_per_year), coalesce(note, '-')) from public.employment_conditions
        where id = 'c3000000-0000-4000-8000-000000000130'),
      (select count(*) from public.employee_record_events
        where organization_id = 'c3000000-0000-4000-8000-000000000110'
          and event_type in ('schedule_updated', 'condition_updated')))
  $read$) as answer(state text);
  if v_state is distinct from '360 - 28 - 2' then
    raise exception 'two corrections at once left: %', v_state;
  end if;
end $$;

select dblink_exec('terms_race_setup', statement) from terms_race_cleanup;
select dblink_disconnect('terms_race_second');
select dblink_disconnect('terms_race_first');
select dblink_disconnect('terms_race_setup');
rollback;
