-- A direct change of a recorded entry that an approved Zeitkorrektur replaced
-- (migration 20271222120020_refuse_a_direct_change_of_corrected_time.sql): a
-- changed entry, a deletion and a block save are refused as stale, and nothing
-- is written or recorded. A block save that names the replaced entry is refused
-- also when it leaves that entry as it is. A correction that still waits for its
-- decision replaces nothing yet, so this rule lets a change pass. A review stays
-- possible: refusing it could leave a pending entry that nobody can decide. Two
-- sessions at once: time_entry_block_saves_concurrency.sql.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select user_id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  first_name || '@corrected-entry.example.test', '', now(), '{}',
  jsonb_build_object('first_name', first_name, 'last_name', 'Muster'), now(), now()
from (values
  ('11820000-0000-4000-8000-000000000001', 'admin'),
  ('11820000-0000-4000-8000-000000000002', 'employee')
) as people(user_id, first_name);
insert into public.organizations (id, name, admin_id, unique_code) values
('11820000-0000-4000-8000-000000000010', 'Corrected entry SQL', '11820000-0000-4000-8000-000000000001', 'CORRENTR');
insert into public.organization_members (organization_id, user_id, role) values
('11820000-0000-4000-8000-000000000010', '11820000-0000-4000-8000-000000000002', 'employee');

-- The employee's blocks of 14 and 15 July 2026, 07:00 to 16:00 with a break,
-- and a clock-in of 16 July that waits for its review. An entry's id ends in
-- its day and its place in the block.
insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status)
select ('11820000-0000-4000-8000-000000000' || day || entry)::uuid, '11820000-0000-4000-8000-000000000002',
  '11820000-0000-4000-8000-000000000010', entry_type, ('2026-07-' || day || ' ' || wall_time || '+02')::timestamptz,
  true, case when day = 16 then 'pending' else 'approved' end::public.time_entry_status
from generate_series(14, 16) day
cross join (values (1, 'clock_in', '07:00'), (2, 'break_start', '12:00'), (3, 'break_end', '12:30'),
  (4, 'clock_out', '16:00')) as entries(entry, entry_type, wall_time)
where day < 16 or entry = 1;

-- Files a correction that moves one entry half an hour later. The Admin's
-- applies at once, the employee's own waits for its decision.
create function pg_temp.correct(p_actor uuid, p_entry_id uuid) returns text language sql as $$
  select public.create_time_correction_request(
    p_organization_id => entry.organization_id,
    p_subject_employee_record_id => record.id,
    p_actor_id => p_actor,
    p_operation_id => gen_random_uuid(),
    p_kind => 'edit',
    p_reason => 'Falsch gebucht',
    p_source_scope_key => encode(extensions.digest(entry.id::text, 'sha256'), 'hex'),
    p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(fact.value)),
    p_proposed_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
      fact.value || jsonb_build_object('timestamp', entry.timestamp + interval '30 minutes'))),
    p_sources => jsonb_build_array(jsonb_build_object('kind', 'legacy_entry', 'id', entry.id,
      'version', (entry.updated_at at time zone 'UTC')::text || '+00')),
    p_responsibility_snapshot => jsonb_build_object('timelineRevision', (
      select revision from public.time_timeline_revisions revisions
      where revisions.organization_id = entry.organization_id))
  ) ->> 'status'
  from public.time_entries entry
  join public.employee_records record
    on record.organization_id = entry.organization_id and record.user_id = entry.user_id
  cross join lateral (select jsonb_build_object('factId', entry.id, 'employeeRecordId', record.id,
    'userId', entry.user_id, 'entryType', entry.entry_type, 'timestamp', entry.timestamp,
    'jobId', entry.job_id, 'activityKind', null, 'isManual', entry.is_manual) as value) fact
  where entry.id = p_entry_id;
$$;

-- The Admin's three direct changes. p_day names the block, p_entry the one entry
-- that is moved an hour later or deleted.
create function pg_temp.change(p_kind text, p_day integer, p_entry integer) returns void language plpgsql as $$
declare
  v_admin constant uuid := '11820000-0000-4000-8000-000000000001';
  v_employee constant uuid := '11820000-0000-4000-8000-000000000002';
  v_org constant uuid := '11820000-0000-4000-8000-000000000010';
  v_id constant uuid := ('11820000-0000-4000-8000-000000000' || p_day || p_entry)::uuid;
  v_later timestamptz := (select entry.timestamp + interval '1 hour' from public.time_entries entry where entry.id = v_id);
begin
  case p_kind
    when 'update' then
      perform public.update_time_entry(v_admin, v_org, v_id, jsonb_build_object('timestamp', v_later));
    when 'delete' then
      perform public.delete_time_entries(v_admin, v_org, array[v_id], array[v_employee]);
    when 'save' then
      perform public.save_time_entry_block(v_admin, v_org, v_employee,
        (select revision from public.time_timeline_revisions where organization_id = v_org),
        (select jsonb_agg(jsonb_build_object('id', entry.id, 'updated_at', entry.updated_at))
          from public.time_entries entry
          where entry.organization_id = v_org and entry.user_id = v_employee
            and (entry.timestamp at time zone 'Europe/Berlin')::date = ('2026-07-' || p_day)::date),
        jsonb_build_array(jsonb_build_object('id', v_id, 'timestamp', v_later)), '[]', '{}');
  end case;
end;
$$;
create function pg_temp.recorded() returns jsonb language sql as $$
  select jsonb_build_array(
    (select jsonb_agg(to_jsonb(entry) order by entry.id) from public.time_entries entry
      where entry.organization_id = '11820000-0000-4000-8000-000000000010'),
    (select count(*) from public.time_entry_audit_events event
      where event.organization_id = '11820000-0000-4000-8000-000000000010'))
$$;
-- New functions are closed by default (migration 20261015100100).
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;
do $$
declare
  v_admin constant uuid := '11820000-0000-4000-8000-000000000001';
  v_employee constant uuid := '11820000-0000-4000-8000-000000000002';
  v_case record;
  v_before jsonb;
  v_refusal text;
begin
  if pg_temp.correct(v_admin, '11820000-0000-4000-8000-000000000151') is distinct from 'approved'
    or pg_temp.correct(v_admin, '11820000-0000-4000-8000-000000000161') is distinct from 'approved'
  then raise exception 'the Admin''s correction did not apply at once'; end if;
  if pg_temp.correct(v_employee, '11820000-0000-4000-8000-000000000141') is distinct from 'submitted'
  then raise exception 'the employee''s own correction did not wait for its decision'; end if;

  -- The clock-in of 15 July is replaced.
  v_before := pg_temp.recorded();
  for v_case in select * from (values
    ('a change of a replaced entry', 'update', 1), ('a deletion of a replaced entry', 'delete', 1),
    ('a block save that moves the replaced entry', 'save', 1),
    ('a block save beside the replaced entry', 'save', 4)) as cases(label, kind, entry)
  loop
    v_refusal := null;
    begin
      perform pg_temp.change(v_case.kind, 15, v_case.entry);
    exception when raise_exception then
      v_refusal := sqlerrm;
    end;
    if v_refusal is distinct from 'stale_version' then
      raise exception '% ended with %', v_case.label, coalesce(v_refusal, 'a change');
    end if;
    if pg_temp.recorded() is distinct from v_before then
      raise exception '% was refused but changed or recorded something', v_case.label;
    end if;
  end loop;

  -- An entry no correction replaced, and a block whose correction still waits.
  perform pg_temp.change('update', 15, 4);
  perform pg_temp.change('save', 14, 4);
  perform pg_temp.change('delete', 14, 2);
  if (select count(*) from public.time_entry_audit_events event
    where event.organization_id = '11820000-0000-4000-8000-000000000010') is distinct from 3
  then raise exception 'a change of time no correction replaced was not made'; end if;

  -- The pending clock-in of 16 July is replaced too, and its review still ends it.
  if public.review_time_entries(v_admin, '11820000-0000-4000-8000-000000000010',
    array['11820000-0000-4000-8000-000000000161'::uuid], 'rejected', array[v_employee]) is distinct from 1
  then raise exception 'a replaced pending entry could not be reviewed'; end if;
end;
$$;
reset role;

do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(v_role, 'app_private.assert_time_entries_not_corrected(uuid, uuid[])', 'execute')
    then raise exception '% can ask which entries a correction replaced', v_role; end if;
  end loop;
end;
$$;

rollback;
