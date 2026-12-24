-- Direct changes of time entries (migrations 20261028140000_audit_own_time_entry_changes.sql
-- and 20271222120019_record_who_changed_recorded_time.sql): a Büro member's own
-- entry is refused by the direct edit and deletion functions, whatever the
-- action passed. The edit function also refuses whoever may not change the
-- entry's person: an employee, Büro for an Admin or another Büro member, a
-- suspended member and a person of another organization. A suspended person's
-- time stays correctable. Every edit or deletion writes an audit event with the actor,
-- the person whose time it is, both personnel records, the time and the entry
-- before and after; an edit that changes nothing writes none. An event and its
-- links outlive the actor's account. The audit table is append-only, for the
-- table owner too, and closed to client roles.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('28100000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'own-entry-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Own"}', now(), now()),
('28100000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'own-entry-buero@example.test', '', now(), '{}',
 '{"first_name":"Buero","last_name":"Own"}', now(), now()),
('28100000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'own-entry-employee@example.test', '', now(), '{}',
 '{"first_name":"Employee","last_name":"Own"}', now(), now()),
('28100000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'own-entry-leaver@example.test', '', now(), '{}',
 '{"first_name":"Leaver","last_name":"Own"}', now(), now()),
('28100000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'own-entry-stranger@example.test', '', now(), '{}',
 '{"first_name":"Stranger","last_name":"Own"}', now(), now()),
('28100000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'own-entry-suspended@example.test', '', now(), '{}',
 '{"first_name":"Suspended","last_name":"Own"}', now(), now()),
('28100000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'own-entry-paused@example.test', '', now(), '{}',
 '{"first_name":"Paused","last_name":"Own"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('28100000-0000-0000-0000-000000000010', 'Own entries SQL',
  '28100000-0000-0000-0000-000000000001', 'OWNENTSQ'),
('28100000-0000-0000-0000-000000000011', 'Own entries other SQL',
  '28100000-0000-0000-0000-000000000005', 'OWNENTSO');
insert into public.organization_members (organization_id, user_id, role) values
('28100000-0000-0000-0000-000000000010', '28100000-0000-0000-0000-000000000002', 'buero'),
('28100000-0000-0000-0000-000000000010', '28100000-0000-0000-0000-000000000003', 'employee'),
('28100000-0000-0000-0000-000000000010', '28100000-0000-0000-0000-000000000004', 'buero'),
('28100000-0000-0000-0000-000000000010', '28100000-0000-0000-0000-000000000006', 'buero'),
('28100000-0000-0000-0000-000000000010', '28100000-0000-0000-0000-000000000007', 'employee');
-- A suspended Büro member and a suspended employee keep their membership rows and roles.
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now()
from public.employee_records record
where record.organization_id = '28100000-0000-0000-0000-000000000010'
  and record.user_id in ('28100000-0000-0000-0000-000000000006', '28100000-0000-0000-0000-000000000007');

insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status) values
('28100000-0000-0000-0000-000000000021', '28100000-0000-0000-0000-000000000001',
  '28100000-0000-0000-0000-000000000010', 'clock_in', now() - interval '3 hours', true, 'approved'),
('28100000-0000-0000-0000-000000000022', '28100000-0000-0000-0000-000000000001',
  '28100000-0000-0000-0000-000000000010', 'clock_out', now() - interval '1 hour', true, 'approved'),
('28100000-0000-0000-0000-000000000023', '28100000-0000-0000-0000-000000000002',
  '28100000-0000-0000-0000-000000000010', 'clock_in', now() - interval '3 hours', true, 'approved'),
('28100000-0000-0000-0000-000000000024', '28100000-0000-0000-0000-000000000003',
  '28100000-0000-0000-0000-000000000010', 'clock_in', now() - interval '3 hours', true, 'approved'),
('28100000-0000-0000-0000-000000000026', '28100000-0000-0000-0000-000000000007',
  '28100000-0000-0000-0000-000000000010', 'clock_in', now() - interval '3 hours', true, 'approved');

create temporary table entries_before on commit drop as
select * from public.time_entries where organization_id = '28100000-0000-0000-0000-000000000010';
grant select on table pg_temp.entries_before to service_role;
create temporary table expected_refusals (label text, statement text, refusal text) on commit drop;
grant all on table pg_temp.expected_refusals to service_role;
insert into pg_temp.expected_refusals values
('Büro edit of an own entry', $sql$
  select public.update_time_entry('28100000-0000-0000-0000-000000000002', '28100000-0000-0000-0000-000000000010',
    '28100000-0000-0000-0000-000000000023', jsonb_build_object('timestamp', now() - interval '4 hours'))
$sql$, 'not_authorized'),
('Büro deletion of an own entry', $sql$
  select public.delete_time_entries('28100000-0000-0000-0000-000000000002', '28100000-0000-0000-0000-000000000010',
    array['28100000-0000-0000-0000-000000000023'::uuid], array['28100000-0000-0000-0000-000000000002'::uuid])
$sql$, 'not_authorized'),
('edit of an entry of another organization', $sql$
  select public.update_time_entry('28100000-0000-0000-0000-000000000005', '28100000-0000-0000-0000-000000000011',
    '28100000-0000-0000-0000-000000000024', '{"job_id": null}'::jsonb)
$sql$, 'entry_not_found');
-- The actor, then the entry: 21 an Admin's, 23 a Büro member's, 24 an employee's.
insert into pg_temp.expected_refusals
select refused.label, format(
  'select public.update_time_entry(%L, ''28100000-0000-0000-0000-000000000010'', %L, jsonb_build_object(''timestamp'', now() - interval ''4 hours''))',
  '28100000-0000-0000-0000-00000000000' || refused.actor, '28100000-0000-0000-0000-0000000000' || refused.entry), 'not_authorized'
from (values
  ('an employee''s edit of an Admin''s entry', 3, 21),
  ('an employee''s edit of an own entry', 3, 24),
  ('Büro edit of an Admin''s entry', 2, 21),
  ('Büro edit of another Büro member''s entry', 4, 23),
  ('a suspended Büro member''s edit of an employee''s entry', 6, 24),
  ('an edit by an Admin of another organization', 5, 24)
) refused(label, actor, entry);

set local role service_role;

do $$
declare
  v_case record;
  v_refusal text;
begin
  for v_case in select * from pg_temp.expected_refusals loop
    v_refusal := null;
    begin
      execute v_case.statement;
    exception when raise_exception then
      v_refusal := sqlerrm;
    end;
    if v_refusal is distinct from v_case.refusal then
      raise exception '% ended with % instead of %', v_case.label, coalesce(v_refusal, 'acceptance'), v_case.refusal;
    end if;
  end loop;
  if exists (
      (select * from pg_temp.entries_before)
      except
      (select * from public.time_entries where organization_id = '28100000-0000-0000-0000-000000000010')
    )
    or exists (select 1 from public.time_entry_audit_events
      where organization_id = '28100000-0000-0000-0000-000000000010')
  then raise exception 'a refused change wrote something'; end if;
end;
$$;

do $$
declare
  v_org constant uuid := '28100000-0000-0000-0000-000000000010';
  v_admin constant uuid := '28100000-0000-0000-0000-000000000001';
  v_old timestamptz;
  v_new timestamptz := date_trunc('minute', now() - interval '4 hours');
  v_event public.time_entry_audit_events;
  v_events text;
begin
  select timestamp into v_old from public.time_entries where id = '28100000-0000-0000-0000-000000000021';

  -- An Admin's own edit applies and is recorded with before and after.
  perform public.update_time_entry(v_admin, v_org, '28100000-0000-0000-0000-000000000021',
    jsonb_build_object('timestamp', v_new));
  select * into strict v_event from public.time_entry_audit_events where organization_id = v_org;
  if v_event.action is distinct from 'edit' or v_event.actor_id is distinct from v_admin
    or v_event.user_id is distinct from v_admin or v_event.is_own_change is distinct from true
    or v_event.entry_id is distinct from '28100000-0000-0000-0000-000000000021'
    or v_event.entry_timestamp is distinct from v_old
    or (v_event.before_entry ->> 'timestamp')::timestamptz is distinct from v_old
    or (v_event.after_entry ->> 'timestamp')::timestamptz is distinct from v_new
    or v_event.before_entry ->> 'entry_type' is distinct from 'clock_in'
    or v_event.after_entry ->> 'entry_type' is distinct from 'clock_in'
  then raise exception 'an Admin''s own edit was not recorded as it happened: %', row_to_json(v_event); end if;
  if (select timestamp from public.time_entries where id = '28100000-0000-0000-0000-000000000021') is distinct from v_new
  then raise exception 'an Admin''s own edit did not apply'; end if;

  -- An edit that changes nothing records nothing. Büro's edit of an employee's entry is recorded.
  perform public.update_time_entry(v_admin, v_org, '28100000-0000-0000-0000-000000000021',
    jsonb_build_object('timestamp', v_new));
  perform public.update_time_entry(v_admin, v_org, '28100000-0000-0000-0000-000000000024',
    '{"job_id": null}'::jsonb);
  perform public.update_time_entry('28100000-0000-0000-0000-000000000002', v_org,
    '28100000-0000-0000-0000-000000000024', jsonb_build_object('timestamp', v_new));
  if (select count(*) from public.time_entry_audit_events where organization_id = v_org) <> 2
  then raise exception 'an edit without a change was recorded, or the edit of another person''s entry was not'; end if;
  select * into strict v_event from public.time_entry_audit_events where organization_id = v_org and not is_own_change;
  if v_event.action is distinct from 'edit'
    or v_event.actor_id is distinct from '28100000-0000-0000-0000-000000000002'
    or v_event.user_id is distinct from '28100000-0000-0000-0000-000000000003'
    or v_event.entry_id is distinct from '28100000-0000-0000-0000-000000000024'
    or (v_event.after_entry ->> 'timestamp')::timestamptz is distinct from v_new
  then raise exception 'a Büro edit of an employee entry was not recorded as it happened: %', row_to_json(v_event); end if;
  if (select timestamp from public.time_entries where id = '28100000-0000-0000-0000-000000000024') is distinct from v_new
  then raise exception 'a Büro edit of an employee entry did not apply'; end if;

  -- An Admin's deletion of an own entry and of another person's records both,
  -- each with its person and its state before.
  if public.delete_time_entries(v_admin, v_org,
    array['28100000-0000-0000-0000-000000000022', '28100000-0000-0000-0000-000000000024']::uuid[],
    array[v_admin, '28100000-0000-0000-0000-000000000003']::uuid[]) is distinct from 2
  then raise exception 'the deletion did not apply'; end if;
  select string_agg(right(event.entry_id::text, 2) || ' of ' || right(event.user_id::text, 1)
      || ' by ' || right(event.actor_id::text, 1) || ' ' || (event.before_entry ->> 'entry_type')
      || ' ' || (event.before_entry ->> 'status') || case when event.after_entry is null then '' else ' with a state after' end,
      ', ' order by event.entry_id)
    into v_events
  from public.time_entry_audit_events event where event.organization_id = v_org and event.action = 'delete';
  if v_events is distinct from '22 of 1 by 1 clock_out approved, 24 of 3 by 1 clock_in approved'
  then raise exception 'the deletion was recorded as %', v_events; end if;

  -- Each event names the personnel records of both people.
  if exists (
    select 1 from public.time_entry_audit_events event
    where event.organization_id = v_org and (
      event.employee_record_id is distinct from (select record.id from public.employee_records record
        where record.organization_id = v_org and record.user_id = event.user_id)
      or event.actor_employee_record_id is distinct from (select record.id from public.employee_records record
        where record.organization_id = v_org and record.user_id = event.actor_id))
  ) then raise exception 'an event names the wrong personnel records'; end if;

  -- The record is append-only, also for the service role.
  begin
    update public.time_entry_audit_events set actor_id = gen_random_uuid() where organization_id = v_org;
    raise exception 'an audit event update was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.time_entry_audit_events where organization_id = v_org;
    raise exception 'an audit event delete was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;

-- A Büro member without recorded time of their own changes an employee's time,
-- leaves the organization and deletes the account. The event keeps both links,
-- and the personnel record it names cannot be deleted.
do $$
declare
  v_org constant uuid := '28100000-0000-0000-0000-000000000010';
  v_leaver constant uuid := '28100000-0000-0000-0000-000000000004';
  v_before public.time_entry_audit_events;
  v_after public.time_entry_audit_events;
begin
  insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status) values
  ('28100000-0000-0000-0000-000000000025', '28100000-0000-0000-0000-000000000003', v_org, 'clock_in',
    now() - interval '2 hours', true, 'approved');
  perform public.update_time_entry(v_leaver, v_org, '28100000-0000-0000-0000-000000000025',
    jsonb_build_object('timestamp', now() - interval '90 minutes'));
  select * into strict v_before from public.time_entry_audit_events where organization_id = v_org and actor_id = v_leaver;
  perform public.remove_member_with_time_capture(v_org, v_leaver, '28100000-0000-0000-0000-000000000001', gen_random_uuid());
  delete from auth.users where id = v_leaver;
  if exists (select 1 from public.profiles where id = v_leaver)
  then raise exception 'the account was not deleted'; end if;
  select * into strict v_after from public.time_entry_audit_events where id = v_before.id;
  if v_after is distinct from v_before or v_after.actor_employee_record_id is null
    or not exists (select 1 from public.employee_records where id = v_after.actor_employee_record_id and user_id is null)
  then raise exception 'the account deletion changed the event: %', row_to_json(v_after); end if;
  begin
    delete from public.employee_records where id = v_after.actor_employee_record_id;
    raise exception 'a personnel record an event names was deleted';
  exception when foreign_key_violation then null;
  end;
end;
$$;

-- Büro changes the time of a suspended employee, and an Admin a Büro member's.
do $$
declare
  v_org constant uuid := '28100000-0000-0000-0000-000000000010';
  v_events text;
begin
  perform public.update_time_entry('28100000-0000-0000-0000-000000000002', v_org,
    '28100000-0000-0000-0000-000000000026', jsonb_build_object('timestamp', now() - interval '4 hours'));
  perform public.update_time_entry('28100000-0000-0000-0000-000000000001', v_org,
    '28100000-0000-0000-0000-000000000023', jsonb_build_object('timestamp', now() - interval '4 hours'));
  select string_agg(right(event.entry_id::text, 2) || ' of ' || right(event.user_id::text, 1)
      || ' by ' || right(event.actor_id::text, 1), ', ' order by event.entry_id)
    into v_events
  from public.time_entry_audit_events event
  where event.organization_id = v_org and event.entry_id in
    ('28100000-0000-0000-0000-000000000023', '28100000-0000-0000-0000-000000000026');
  if v_events is distinct from '23 of 2 by 1, 26 of 7 by 2'
  then raise exception 'the permitted edits were recorded as %', v_events; end if;
end;
$$;

-- An event without its people is refused.
do $$
begin
  insert into public.time_entry_audit_events (
    organization_id, entry_id, actor_id, action, entry_timestamp, before_entry
  ) values (
    '28100000-0000-0000-0000-000000000010', gen_random_uuid(), '28100000-0000-0000-0000-000000000001', 'delete', now(), '{}'
  );
  raise exception 'an event without its people was accepted';
exception when check_violation then null;
end;
$$;

-- The event-history guard refuses a rewrite by the table owner too.
do $$
begin
  begin
    update public.time_entry_audit_events set actor_id = gen_random_uuid()
    where organization_id = '28100000-0000-0000-0000-000000000010';
    raise exception 'an owner rewrite of an audit event was accepted';
  exception when raise_exception then
    if sqlerrm <> 'event_ledger_history_immutable' then raise; end if;
  end;
  begin
    delete from public.time_entry_audit_events where organization_id = '28100000-0000-0000-0000-000000000010';
    raise exception 'an owner delete of an audit event was accepted';
  exception when raise_exception then
    if sqlerrm <> 'event_ledger_history_immutable' then raise; end if;
  end;
  if (select count(*) from public.time_entry_audit_events
      where organization_id = '28100000-0000-0000-0000-000000000010') <> 7
  then raise exception 'an audit event changed despite the guard'; end if;
end;
$$;

do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(v_role, 'public.time_entry_audit_events', 'select')
      or has_table_privilege(v_role, 'public.time_entry_audit_events', 'insert')
      or has_function_privilege(v_role, 'public.update_time_entry(uuid, uuid, uuid, jsonb)', 'execute')
    then raise exception '% reaches the own-entry audit', v_role; end if;
  end loop;
  if not has_function_privilege('service_role', 'public.update_time_entry(uuid, uuid, uuid, jsonb)', 'execute')
  then raise exception 'update_time_entry lost its service_role grant'; end if;
end;
$$;

-- The organization's deletion takes its audit events with it.
delete from public.organizations where id = '28100000-0000-0000-0000-000000000010';
do $$
begin
  if exists (select 1 from public.time_entry_audit_events
    where organization_id = '28100000-0000-0000-0000-000000000010')
  then raise exception 'an organization deletion left audit events'; end if;
end;
$$;

rollback;
