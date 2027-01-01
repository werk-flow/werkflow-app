-- save_time_entry_block (migrations 20271222120009_save_a_recorded_block_at_once.sql
-- and 20271222120019_record_who_changed_recorded_time.sql): the changed times,
-- new breaks and removed breaks of a recorded block apply together, and a
-- refusal leaves every entry as it was. Every change is recorded with who made
-- it and whose time it is. A new break keeps the job of the work it interrupts,
-- and starts or refuses no job. A deleted block leaves the entry that the next
-- block starts with. A suspended actor
-- saves nothing. A suspended person's time stays correctable by whoever their
-- kept role allows. Two sessions at once: time_entry_block_saves_concurrency.sql.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select user_id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  first_name || '@block-save.example.test', '', now(), '{}',
  jsonb_build_object('first_name', first_name, 'last_name', 'Block'), now(), now()
from (values
  ('11470000-0000-4000-8000-000000000001', 'admin'),
  ('11470000-0000-4000-8000-000000000002', 'buero'),
  ('11470000-0000-4000-8000-000000000003', 'employee'),
  ('11470000-0000-4000-8000-000000000004', 'colleague'),
  ('11470000-0000-4000-8000-000000000005', 'stranger'),
  ('11470000-0000-4000-8000-000000000006', 'suspended')
) as people(user_id, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
('11470000-0000-4000-8000-000000000010', 'Block save SQL', '11470000-0000-4000-8000-000000000001', 'BLOCKSAV'),
('11470000-0000-4000-8000-000000000011', 'Block save other SQL', '11470000-0000-4000-8000-000000000005', 'BLOCKSAO');
insert into public.organization_members (organization_id, user_id, role) values
('11470000-0000-4000-8000-000000000010', '11470000-0000-4000-8000-000000000002', 'buero'),
('11470000-0000-4000-8000-000000000010', '11470000-0000-4000-8000-000000000003', 'employee'),
('11470000-0000-4000-8000-000000000010', '11470000-0000-4000-8000-000000000004', 'buero'),
('11470000-0000-4000-8000-000000000010', '11470000-0000-4000-8000-000000000006', 'buero');
-- A suspended Büro member, who keeps the membership row and its role. The one Admin is the owner,
-- whom the product never suspends.
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now()
from public.employee_records record
where record.organization_id = '11470000-0000-4000-8000-000000000010'
  and record.user_id = '11470000-0000-4000-8000-000000000006';
insert into public.jobs (id, organization_id, title, job_number, status, created_by) values
('11470000-0000-4000-8000-000000000021', '11470000-0000-4000-8000-000000000010', 'Eigener Auftrag',
  'BLOCK-1', 'in_bearbeitung', '11470000-0000-4000-8000-000000000001'),
('11470000-0000-4000-8000-000000000022', '11470000-0000-4000-8000-000000000011', 'Fremder Auftrag',
  'BLOCK-2', 'in_bearbeitung', '11470000-0000-4000-8000-000000000005');
insert into public.jobs (id, organization_id, title, job_number, execution_state, created_by) values
('11470000-0000-4000-8000-000000000023', '11470000-0000-4000-8000-000000000010', 'Fertiger Auftrag',
  'BLOCK-3', 'execution_complete', '11470000-0000-4000-8000-000000000001'),
('11470000-0000-4000-8000-000000000024', '11470000-0000-4000-8000-000000000010', 'Unterbrochener Auftrag',
  'BLOCK-4', 'interrupted', '11470000-0000-4000-8000-000000000001');

-- One block of 15 July 2026 for each person: 07:00 to 16:00 with a break from
-- 12:00 to 12:30. The last digit of the entry id counts the entry, the one
-- before it the person.
insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status, updated_at)
select ('11470000-0000-4000-8000-0000000001' || person || entry)::uuid,
  ('11470000-0000-4000-8000-00000000000' || person)::uuid,
  case when person = 5 then '11470000-0000-4000-8000-000000000011'::uuid
    else '11470000-0000-4000-8000-000000000010'::uuid end,
  entry_type, recorded_at::timestamptz, true, 'approved', '2026-07-15 20:00:00.123456+02'
from generate_series(1, 6) person
cross join (values
  (1, 'clock_in', '2026-07-15 07:00+02'), (2, 'break_start', '2026-07-15 12:00+02'),
  (3, 'break_end', '2026-07-15 12:30+02'), (4, 'clock_out', '2026-07-15 16:00+02')
) as entries(entry, entry_type, recorded_at);

-- June closes after its time was recorded. Its close version is a placeholder:
-- the foreign key is deferred to commit, and this file rolls back.
insert into public.time_periods (
  organization_id, period_start_date, period_end_date, prepared_by, state, current_close_version_id
) values (
  '11470000-0000-4000-8000-000000000010', '2026-06-01', '2026-06-30',
  '11470000-0000-4000-8000-000000000001', 'closed', gen_random_uuid()
);

create function pg_temp.versions(p_person integer) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object(
    'id', '11470000-0000-4000-8000-0000000001' || p_person || entry,
    'updated_at', '2026-07-15 20:00:00.123456+02') order by entry)
  from generate_series(1, 4) entry
$$;
create function pg_temp.changes(p_person integer, p_day date) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object(
    'id', '11470000-0000-4000-8000-0000000001' || p_person || entry,
    'timestamp', p_day::text || ' ' || wall_time || '+02') order by entry)
  from (values (1, '07:00'), (2, '12:00'), (3, '12:30'), (4, '16:00')) as times(entry, wall_time)
$$;
create function pg_temp.revision() returns bigint language sql as $$
  select revision from public.time_timeline_revisions
  where organization_id = '11470000-0000-4000-8000-000000000010'
$$;
-- The time a refusal must leave alone.
create function pg_temp.recorded() returns jsonb language sql as $$
  select jsonb_agg(to_jsonb(entry) order by entry.id) from public.time_entries entry
  where entry.organization_id in
    ('11470000-0000-4000-8000-000000000010', '11470000-0000-4000-8000-000000000011')
$$;

-- Every call a refusal is expected of: the actor, the person of the block, and
-- the arguments that differ from moving that block to 16 July.
create temporary table refused_saves (
  label text, refusal text, actor integer default 1, person integer default 3,
  organization_id uuid default '11470000-0000-4000-8000-000000000010',
  stale_revision boolean default false, versions jsonb, changes jsonb,
  added jsonb default '[]', removed_ids uuid[] default '{}'
) on commit drop;
insert into refused_saves (label, refusal, actor, person) values
('an employee moves the own block', 'not_authorized', 3, 3),
('an employee moves the block of an Admin', 'not_authorized', 3, 1),
('Büro moves the own block', 'not_authorized', 2, 2),
('Büro moves the block of another Büro member', 'not_authorized', 2, 4),
('Büro moves the block of an Admin', 'not_authorized', 2, 1),
('a suspended Büro member moves an employee''s block', 'not_authorized', 6, 3),
('Büro moves the block of a suspended Büro member', 'not_authorized', 2, 6),
('a stranger moves a block', 'not_a_member', 5, 3),
('a block of another organization', 'entry_not_found', 1, 5);
insert into refused_saves (label, refusal, actor, person, changes, removed_ids) values
('Büro deletes the own block', 'not_authorized', 2, 2, '[]',
  array(select ('11470000-0000-4000-8000-00000000012' || entry)::uuid from generate_series(1, 4) entry));
insert into refused_saves (label, refusal, versions) values
('no entry of the block is named', 'invalid_input', '[]'),
('a changed entry is missing from the block', 'invalid_input', pg_temp.versions(3) - 0),
('the block holds an entry of another person', 'entry_not_found',
  pg_temp.versions(3) || jsonb_path_query_array(pg_temp.versions(4), '$[0]')),
('the block holds an entry of another organization', 'entry_not_found',
  pg_temp.versions(3) || jsonb_path_query_array(pg_temp.versions(5), '$[0]')),
('an entry changed since it was read', 'stale_version',
  jsonb_set(pg_temp.versions(3), '{3,updated_at}', '"2026-07-15 20:00:00.123455+02"'));
insert into refused_saves (label, refusal, changes) values
('nothing to save', 'invalid_input', '[]'),
('one entry is changed twice', 'invalid_input',
  pg_temp.changes(3, '2026-07-16') || jsonb_path_query_array(pg_temp.changes(3, '2026-07-17'), '$[0]')),
('a change that names no field', 'invalid_input', '[{"id": "11470000-0000-4000-8000-000000000131"}]'),
('a move into a closed month', 'period_closed', pg_temp.changes(3, '2026-06-30')),
('a job of another organization', 'job_not_found',
  jsonb_set(pg_temp.changes(3, '2026-07-16'), '{0,job_id}', '"11470000-0000-4000-8000-000000000022"'));
insert into refused_saves (label, refusal, added) values
('a new clock-in', 'invalid_input', '[{"entry_type": "clock_in", "timestamp": "2026-07-16 17:00+02"}]'),
('a new entry without a type', 'invalid_input', '[{"timestamp": "2026-07-16 17:00+02"}]'),
('a new break without a time', 'invalid_input', '[{"entry_type": "break_start"}]'),
('a new break in a closed month', 'period_closed',
  '[{"entry_type": "break_start", "timestamp": "2026-06-30 13:00+02"}]');
insert into refused_saves (label, refusal, removed_ids) values
('an entry is changed and removed', 'invalid_input', array['11470000-0000-4000-8000-000000000132'::uuid]),
('an entry of another person is removed', 'invalid_input', array['11470000-0000-4000-8000-000000000141'::uuid]);
insert into refused_saves (label, refusal, stale_revision) values
('other time was written since the day was read', 'timeline_changed', true);
grant execute on all functions in schema pg_temp to service_role;
grant all on table pg_temp.refused_saves to service_role;

set local role service_role;
do $$
declare
  v_case pg_temp.refused_saves;
  v_before constant jsonb := pg_temp.recorded();
  v_refusal text;
begin
  for v_case in select * from pg_temp.refused_saves loop
    v_refusal := null;
    begin
      perform public.save_time_entry_block(
        ('11470000-0000-4000-8000-00000000000' || v_case.actor)::uuid, v_case.organization_id,
        ('11470000-0000-4000-8000-00000000000' || v_case.person)::uuid,
        pg_temp.revision() - case when v_case.stale_revision then 1 else 0 end,
        coalesce(v_case.versions, pg_temp.versions(v_case.person)),
        coalesce(v_case.changes, pg_temp.changes(v_case.person, '2026-07-16')),
        v_case.added, v_case.removed_ids);
    exception when raise_exception or sqlstate 'WFP01' then
      v_refusal := sqlerrm;
    end;
    if v_refusal is distinct from v_case.refusal then
      raise exception '% ended with % instead of %', v_case.label, coalesce(v_refusal, 'a save'), v_case.refusal;
    end if;
    if pg_temp.recorded() is distinct from v_before then
      raise exception '% was refused but changed the recorded time', v_case.label;
    end if;
  end loop;
  if exists (select 1 from public.time_entry_audit_events
    where organization_id = '11470000-0000-4000-8000-000000000010')
  then raise exception 'a refused save was recorded as a change'; end if;
end;
$$;

-- Büro moves a suspended employee's block to the next day and swaps its break.
-- An Admin does the same with the own block.
reset role;
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now()
from public.employee_records record
where record.organization_id = '11470000-0000-4000-8000-000000000010'
  and record.user_id = '11470000-0000-4000-8000-000000000003';
set local role service_role;
do $$
declare
  v_org constant uuid := '11470000-0000-4000-8000-000000000010';
  v_case record;
  v_block text;
  v_events text;
begin
  for v_case in select * from (values (2, 3), (1, 1)) as saves(actor, person) loop
    perform public.save_time_entry_block(
      ('11470000-0000-4000-8000-00000000000' || v_case.actor)::uuid, v_org,
      ('11470000-0000-4000-8000-00000000000' || v_case.person)::uuid, pg_temp.revision(),
      pg_temp.versions(v_case.person),
      jsonb_set(jsonb_path_query_array(pg_temp.changes(v_case.person, '2026-07-16'), '$[0,3]'),
        '{0,job_id}', '"11470000-0000-4000-8000-000000000021"'),
      '[{"entry_type": "break_start", "timestamp": "2026-07-16 13:00+02"},
        {"entry_type": "break_end", "timestamp": "2026-07-16 13:20+02"}]',
      array[('11470000-0000-4000-8000-0000000001' || v_case.person || 2)::uuid,
        ('11470000-0000-4000-8000-0000000001' || v_case.person || 3)::uuid]);
    select string_agg(entry.entry_type || to_char(entry.timestamp at time zone 'Europe/Berlin', ' DD HH24:MI ')
        || entry.status || case when entry.job_id is null then '' else ' job' end, ', ' order by entry.timestamp)
      into v_block
    from public.time_entries entry
    where entry.organization_id = v_org
      and entry.user_id = ('11470000-0000-4000-8000-00000000000' || v_case.person)::uuid
      and entry.is_manual;
    if v_block is distinct from 'clock_in 16 07:00 approved job, break_start 16 13:00 approved, '
      || 'break_end 16 13:20 approved job, clock_out 16 16:00 approved'
    then raise exception 'the saved block of person % reads %', v_case.person, v_block; end if;
    if (select count(*) from public.time_entries entry
      where entry.organization_id = v_org and entry.reviewed_at is not null
        and entry.reviewed_by = ('11470000-0000-4000-8000-00000000000' || v_case.actor)::uuid) <> 2
    then raise exception 'the new breaks do not name who entered them'; end if;

    select string_agg(event.action || ' ' || (event.before_entry ->> 'entry_type')
        || to_char(event.entry_timestamp at time zone 'Europe/Berlin', ' DD HH24:MI')
        || coalesce(to_char((event.after_entry ->> 'timestamp')::timestamptz at time zone 'Europe/Berlin',
          ' to DD HH24:MI'), '') || case when event.after_entry ->> 'job_id' is null then '' else ' job' end,
        ', ' order by event.entry_timestamp)
      into v_events
    from public.time_entry_audit_events event
    where event.organization_id = v_org
      and event.actor_id = ('11470000-0000-4000-8000-00000000000' || v_case.actor)::uuid
      and event.user_id = ('11470000-0000-4000-8000-00000000000' || v_case.person)::uuid
      and event.is_own_change = (v_case.actor = v_case.person);
    if v_events is distinct from 'edit clock_in 15 07:00 to 16 07:00 job, delete break_start 15 12:00, '
      || 'delete break_end 15 12:30, edit clock_out 15 16:00 to 16 16:00'
    then raise exception 'the save of person % was recorded as %', v_case.person, v_events; end if;
  end loop;
  if (select count(*) from public.time_entry_audit_events where organization_id = v_org) <> 8
  then raise exception 'the saves recorded more than their eight changes'; end if;
end;
$$;

-- Work on a finished job until 12:00, a break, then work on an interrupted job.
-- One save adds a break to the first and two to the second. Its caller read the
-- block before the break at 12:00 was recorded, so it names only the clock-in and
-- the clock-out. Each new break end names the job of its work, and neither job
-- starts again. Refused work, another person's work and the work of another day
-- give no job: they name another one here, and a block without a job stays
-- without one.
reset role;
insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status)
select id::uuid, user_id::uuid, '11470000-0000-4000-8000-000000000010', 'clock_in', recorded_at::timestamptz, true,
  status::public.time_entry_status
from (values
  ('11470000-0000-4000-8000-000000000251', '11470000-0000-4000-8000-000000000004', '2026-07-15 13:00+02', 'rejected'),
  ('11470000-0000-4000-8000-000000000252', '11470000-0000-4000-8000-000000000002', '2026-07-14 07:00+02', 'approved'),
  ('11470000-0000-4000-8000-000000000253', '11470000-0000-4000-8000-000000000004', '2026-07-16 07:00+02', 'approved'),
  ('11470000-0000-4000-8000-000000000254', '11470000-0000-4000-8000-000000000002', '2026-07-15 13:30+02', 'approved')
) as work(id, user_id, recorded_at, status);
update public.time_entries set job_id = '11470000-0000-4000-8000-000000000021'
where id in ('11470000-0000-4000-8000-000000000251', '11470000-0000-4000-8000-000000000252',
  '11470000-0000-4000-8000-000000000253', '11470000-0000-4000-8000-000000000254');
update public.time_entries set job_id = '11470000-0000-4000-8000-000000000023'
where id = '11470000-0000-4000-8000-000000000141';
update public.time_entries set job_id = '11470000-0000-4000-8000-000000000024'
where id = '11470000-0000-4000-8000-000000000143';
set local role service_role;
do $$
declare
  v_org constant uuid := '11470000-0000-4000-8000-000000000010';
  v_person constant uuid := '11470000-0000-4000-8000-000000000004';
  v_block text;
  v_jobs text;
begin
  perform public.save_time_entry_block('11470000-0000-4000-8000-000000000001', v_org, v_person, pg_temp.revision(),
    (select jsonb_agg(jsonb_build_object('id', entry.id, 'updated_at', entry.updated_at))
      from public.time_entries entry where entry.id in
        ('11470000-0000-4000-8000-000000000141', '11470000-0000-4000-8000-000000000144')),
    '[]',
    '[{"entry_type": "break_start", "timestamp": "2026-07-15 09:00+02"},
      {"entry_type": "break_end", "timestamp": "2026-07-15 09:15+02"},
      {"entry_type": "break_start", "timestamp": "2026-07-15 14:00+02"},
      {"entry_type": "break_end", "timestamp": "2026-07-15 14:20+02"},
      {"entry_type": "break_start", "timestamp": "2026-07-15 15:00+02"},
      {"entry_type": "break_end", "timestamp": "2026-07-15 15:10+02"}]', '{}');
  select string_agg(entry.entry_type || to_char(entry.timestamp at time zone 'Europe/Berlin', ' HH24:MI')
      || coalesce(' ' || job.job_number, ''), ', ' order by entry.timestamp)
    into v_block
  from public.time_entries entry left join public.jobs job on job.id = entry.job_id
  where entry.organization_id = v_org and entry.user_id = v_person
    and entry.status = 'approved' and entry.timestamp < '2026-07-16';
  if v_block is distinct from 'clock_in 07:00 BLOCK-3, break_start 09:00, break_end 09:15 BLOCK-3, '
    || 'break_start 12:00, break_end 12:30 BLOCK-4, break_start 14:00, break_end 14:20 BLOCK-4, '
    || 'break_start 15:00, break_end 15:10 BLOCK-4, clock_out 16:00'
  then raise exception 'the block with new breaks reads %', v_block; end if;
  select string_agg(job.job_number || ' ' || job.execution_state || ' ' || job.execution_version || ' '
      || (select count(*) from public.work_execution_events event where event.job_id = job.id), ', ' order by job.job_number)
    into v_jobs
  from public.jobs job where job.id in
    ('11470000-0000-4000-8000-000000000023', '11470000-0000-4000-8000-000000000024');
  if v_jobs is distinct from 'BLOCK-3 execution_complete 0 0, BLOCK-4 interrupted 0 0'
  then raise exception 'a new break changed the state of its job: %', v_jobs; end if;

  perform public.save_time_entry_block('11470000-0000-4000-8000-000000000001', v_org,
    '11470000-0000-4000-8000-000000000002', pg_temp.revision(), pg_temp.versions(2), '[]',
    '[{"entry_type": "break_start", "timestamp": "2026-07-15 09:00+02"},
      {"entry_type": "break_end", "timestamp": "2026-07-15 09:15+02"}]', '{}');
  if (select count(*) from public.time_entries entry
    where entry.user_id = '11470000-0000-4000-8000-000000000002' and entry.job_id is null
      and entry.entry_type = 'break_end' and entry.timestamp = '2026-07-15 09:15+02') <> 1
  then raise exception 'a new break took the job of another day'; end if;
end;
$$;

-- The calendar deletes the first of two blocks that share the break end at 12:30: that entry stays as
-- the clock-in of the second block, with its job. The history holds one deletion for each removed
-- entry, as a deletion always records it, and one edit for the entry that stays.
do $$
declare
  v_admin constant uuid := '11470000-0000-4000-8000-000000000001';
  v_org constant uuid := '11470000-0000-4000-8000-000000000010';
  v_person constant uuid := '11470000-0000-4000-8000-000000000004';
  v_before bigint;
  v_block text;
  v_events text;
begin
  select count(*) into v_before from public.time_entry_audit_events
  where organization_id = v_org and user_id = v_person;
  perform public.save_time_entry_block(v_admin, v_org, v_person, pg_temp.revision(),
    (select jsonb_agg(jsonb_build_object('id', entry.id, 'updated_at', entry.updated_at))
      from public.time_entries entry where entry.user_id = v_person and entry.status = 'approved'
        and entry.timestamp <= '2026-07-15 12:30+02'),
    '[{"id": "11470000-0000-4000-8000-000000000143", "entry_type": "clock_in"}]', '[]',
    (select array_agg(entry.id) from public.time_entries entry
      where entry.user_id = v_person and entry.status = 'approved' and entry.timestamp < '2026-07-15 12:30+02'));
  select string_agg(entry.entry_type || to_char(entry.timestamp at time zone 'Europe/Berlin', ' HH24:MI')
      || coalesce(' ' || job.job_number, ''), ', ' order by entry.timestamp)
    into v_block
  from public.time_entries entry left join public.jobs job on job.id = entry.job_id
  where entry.organization_id = v_org and entry.user_id = v_person
    and entry.status = 'approved' and entry.timestamp < '2026-07-16';
  if v_block is distinct from 'clock_in 12:30 BLOCK-4, break_start 14:00, break_end 14:20 BLOCK-4, '
    || 'break_start 15:00, break_end 15:10 BLOCK-4, clock_out 16:00'
  then raise exception 'after the deletion of the first block the day reads %', v_block; end if;
  select string_agg(event.action || ' ' || (event.before_entry ->> 'entry_type')
      || to_char(event.entry_timestamp at time zone 'Europe/Berlin', ' HH24:MI')
      || coalesce(' to ' || (event.after_entry ->> 'entry_type'), ''), ', ' order by event.entry_timestamp)
    into v_events
  from public.time_entry_audit_events event
  where event.organization_id = v_org and event.user_id = v_person and event.actor_id = v_admin;
  if v_before is distinct from 0 or v_events is distinct from 'delete clock_in 07:00, delete break_start 09:00, '
    || 'delete break_end 09:15, delete break_start 12:00, edit break_end 12:30 to clock_in'
  then raise exception 'the deletion was recorded as % after % earlier changes', v_events, v_before; end if;
end;
$$;
reset role;

do $$
begin
  if has_function_privilege('authenticated',
      'public.save_time_entry_block(uuid,uuid,uuid,bigint,jsonb,jsonb,jsonb,uuid[])', 'execute')
    or has_function_privilege('anon',
      'public.save_time_entry_block(uuid,uuid,uuid,bigint,jsonb,jsonb,jsonb,uuid[])', 'execute')
  then raise exception 'a client role can save a recorded block past the server action'; end if;
end;
$$;

rollback;
