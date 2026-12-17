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
