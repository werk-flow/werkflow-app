-- A reopened month whose entry or exit dates changed since its close does not
-- lose a person silently (werk-flow/werkflow-planning#1246): recorded time
-- outside the employment refuses the close, and a person of the last close who
-- no longer belongs to the month leaves it only with an approval. Both findings
-- name a person the preparation holds no result for.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('12460000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'left-out-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('12460000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'left-out-employee@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('12460000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Wiedereintritt',
 '12460000-0000-4000-8000-000000000001', 'LEFTOUTP');
insert into public.organization_members (organization_id, user_id, role) values
('12460000-0000-4000-8000-000000000010', '12460000-0000-4000-8000-000000000002', 'employee');
update public.employee_records set entry_date = '2026-06-01'
where organization_id = '12460000-0000-4000-8000-000000000010';
select public.open_time_account(organization_id, id, 0, '2026-06-01', 'Test-Eröffnung',
  '12460000-0000-4000-8000-000000000001', gen_random_uuid(), repeat('a', 64))
from public.employee_records where organization_id = '12460000-0000-4000-8000-000000000010';

create function pg_temp.max_record() returns uuid language sql as $$
  select id from public.employee_records
  where organization_id = '12460000-0000-4000-8000-000000000010'
    and user_id = '12460000-0000-4000-8000-000000000002';
$$;

-- Prepares June with a plus of 60 minutes for everyone employed in it, and with one finding about
-- Max when a kind is given. Returns the calculation.
create function pg_temp.prepare_june(p_kind text, p_severity text) returns uuid language sql as $$
  select public.prepare_time_period(
    '12460000-0000-4000-8000-000000000001', '12460000-0000-4000-8000-000000000010', '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint('12460000-0000-4000-8000-000000000010', '2026-06-01', '2026-06-30'),
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_record_id', record.id,
      'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
      'source_seconds', 3600, 'source_minutes', 60, 'credited_minutes', 60, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 60,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 60, 'authoritative_targets', false))
      from public.employee_records record
      where record.organization_id = '12460000-0000-4000-8000-000000000010'
        and record.entry_date <= '2026-06-30'),
    '[]', '[]',
    case when p_kind is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object(
      'employee_record_id', pg_temp.max_record(), 'local_date', null, 'finding_kind', p_kind,
      'severity', p_severity, 'source_fingerprint', repeat('b', 64), 'explanation', '{}'::jsonb)) end,
    gen_random_uuid(), repeat('c', 64));
$$;

-- Closes the prepared June. Returns the refusal, or null when it closed.
create function pg_temp.close_june() returns text language plpgsql as $$
begin
  perform public.close_time_period('12460000-0000-4000-8000-000000000001', period.organization_id, period.id,
    gen_random_uuid(), repeat('d', 64))
  from public.time_periods period
  where period.organization_id = '12460000-0000-4000-8000-000000000010' and period.period_start_date = '2026-06-01';
  return null;
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.max_balance() returns integer language sql as $$
  select current_balance_minutes from public.time_accounts
  where organization_id = '12460000-0000-4000-8000-000000000010' and employee_record_id = pg_temp.max_record();
$$;
grant execute on all functions in schema pg_temp to service_role;

set local role service_role;

do $$
declare
  v_admin constant uuid := '12460000-0000-4000-8000-000000000001';
  v_org constant uuid := '12460000-0000-4000-8000-000000000010';
  v_calculation uuid;
  v_answer text;
begin
  perform pg_temp.prepare_june(null, null);
  v_answer := pg_temp.close_june();
  if v_answer is not null or pg_temp.max_balance() is distinct from 60 then
    raise exception 'the first close of June answered % with a balance of %', v_answer, pg_temp.max_balance();
  end if;

  -- Max left and came back: the entry date of the comeback takes June out of the employment.
  perform public.reopen_time_period(v_admin, v_org, period.id, 'Nachtrag', gen_random_uuid(), repeat('e', 64))
  from public.time_periods period where period.organization_id = v_org and period.period_start_date = '2026-06-01';
  update public.employee_records set entry_date = '2026-09-01' where id = pg_temp.max_record();

  perform pg_temp.prepare_june('time_outside_employment', 'close_blocked');
  v_answer := pg_temp.close_june();
  if v_answer is distinct from 'close_blocked_finding' then
    raise exception 'June with time outside the employment answered %', coalesce(v_answer, 'closed');
  end if;

  v_calculation := pg_temp.prepare_june('left_since_close', 'approval_required');
  v_answer := pg_temp.close_june();
  if v_answer is distinct from 'approval_required_finding' then
    raise exception 'June without a person of its last close answered %', coalesce(v_answer, 'closed');
  end if;
  perform public.decide_time_period_finding(v_admin, v_org, finding.id, 'approved', 'Daten geprüft', gen_random_uuid())
  from public.time_period_findings finding
  where finding.organization_id = v_org and finding.calculation_id = v_calculation;
  v_answer := pg_temp.close_june();
  if v_answer is not null then
    raise exception 'June did not close after the approval: %', v_answer;
  end if;
  if pg_temp.max_balance() is distinct from 0 then
    raise exception 'the approved close left Max a balance of %', pg_temp.max_balance();
  end if;
end;
$$;

rollback;
