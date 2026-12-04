-- The Bereitschaftspauschale (migration
-- 20271003130001_pay_a_standby_allowance_through_the_payroll_export.sql): a
-- new organization has none. Only the organization's Admin sets it, from a
-- start date after every closed period; each change records who, when, and
-- the amount and unit before and after, and the history refuses UPDATE and
-- DELETE (security_boundaries.sql). The server writes only through the
-- function, which holds the period-order lock a close takes. The on-call
-- coverage of a past instant never changes with a later shift write, and a
-- mapping without the Pauschale's Lohnart still reserves an export.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('68400000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'allowance-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Pauschale"}', now(), now()),
('68400000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'allowance-buero@example.test', '', now(), '{}',
 '{"first_name":"Büro","last_name":"Pauschale"}', now(), now()),
('68400000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'allowance-foreign-admin@example.test', '', now(), '{}',
 '{"first_name":"Fremd","last_name":"Pauschale"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('68400000-0000-4000-8000-000000000010', 'Standby allowance SQL',
  '68400000-0000-4000-8000-000000000001', 'ALLOWNCA'),
('68400000-0000-4000-8000-000000000011', 'Standby allowance foreign SQL',
  '68400000-0000-4000-8000-000000000003', 'ALLOWNCB');
insert into public.organization_members (organization_id, user_id, role) values
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000002', 'buero');

-- March 2026 is closed.
insert into public.time_periods
  (organization_id, period_start_date, period_end_date, state, prepared_by, current_close_version_id) values
('68400000-0000-4000-8000-000000000010', '2026-03-01', '2026-03-31', 'closed',
 '68400000-0000-4000-8000-000000000001', '68400000-0000-4000-8000-000000000040');

-- The server's role, as the action calls the function.
set local role service_role;

do $$
declare
  v_org constant uuid := '68400000-0000-4000-8000-000000000010';
  v_admin constant uuid := '68400000-0000-4000-8000-000000000001';
  v_buero constant uuid := '68400000-0000-4000-8000-000000000002';
  v_foreign_admin constant uuid := '68400000-0000-4000-8000-000000000003';
  v_rule public.standby_allowance_rules;
begin
  if exists (select 1 from public.standby_allowance_rules where organization_id = v_org) then
    raise exception 'a new organization starts with a Pauschale';
  end if;

  -- Büro and the Admin of another organization are refused.
  begin
    perform public.save_standby_allowance_rule(v_buero, v_org, 10000, 'week', '2026-05-01', 0);
    raise exception 'Büro set the Pauschale';
  exception when others then
    if sqlerrm is distinct from 'not_authorized' then raise; end if;
  end;
  begin
    perform public.save_standby_allowance_rule(v_foreign_admin, v_org, 10000, 'week', '2026-05-01', 0);
    raise exception 'a foreign Admin set the Pauschale';
  exception when others then
    if sqlerrm is distinct from 'not_authorized' then raise; end if;
  end;

  -- A start in or before a closed period is refused: the amount of a closed month never changes.
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 10000, 'week', '2026-03-15', 0);
    raise exception 'a Pauschale inside a closed period was saved';
  exception when sqlstate 'WFP01' then null;
  end;
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 10000, 'week', '2026-02-01', 0);
    raise exception 'a Pauschale before a closed period was saved';
  exception when sqlstate 'WFP01' then null;
  end;

  -- Amounts are whole cents within 1 cent and 10.000 €, with a known unit, or off with neither.
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 0, 'week', '2026-05-01', 0);
    raise exception 'a Pauschale of 0 cents was saved';
  exception when others then
    if sqlerrm is distinct from 'invalid_input' then raise; end if;
  end;
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 1000001, 'week', '2026-05-01', 0);
    raise exception 'a Pauschale above 10.000 € was saved';
  exception when others then
    if sqlerrm is distinct from 'invalid_input' then raise; end if;
  end;
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 10000, 'month', '2026-05-01', 0);
    raise exception 'a Pauschale per month was saved';
  exception when others then
    if sqlerrm is distinct from 'invalid_input' then raise; end if;
  end;
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 10000, null, '2026-05-01', 0);
    raise exception 'an amount without a unit was saved';
  exception when others then
    if sqlerrm is distinct from 'invalid_input' then raise; end if;
  end;

  -- The server cannot write the history past the function.
  begin
    insert into public.standby_allowance_rules (organization_id, effective_from, amount_cents, unit, recorded_by)
    values (v_org, '2026-06-01', 10000, 'week', v_admin);
    raise exception 'the server wrote a Pauschale past the function';
  exception when insufficient_privilege then null;
  end;

  -- Switching off what is already off, and a form older than the history, are refused.
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, null, null, '2026-05-01', 0);
    raise exception 'an unchanged Pauschale was saved';
  exception when others then
    if sqlerrm is distinct from 'standby_allowance_unchanged' then raise; end if;
  end;
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 10000, 'week', '2026-05-01', 1);
    raise exception 'a stale form saved the Pauschale';
  exception when others then
    if sqlerrm is distinct from 'settings_changed' then raise; end if;
  end;
  if exists (select 1 from public.standby_allowance_rules where organization_id = v_org) then
    raise exception 'a refused save left a row';
  end if;

  -- The Admin's 100 € per week from May: recorded with who, when, before and after.
  perform public.save_standby_allowance_rule(v_admin, v_org, 10000, 'week', '2026-05-01', 0);
  select * into strict v_rule from public.standby_allowance_rules where organization_id = v_org;
  if v_rule.effective_from is distinct from '2026-05-01' or v_rule.amount_cents is distinct from 10000
    or v_rule.unit is distinct from 'week' or v_rule.previous_amount_cents is not null
    or v_rule.previous_unit is not null or v_rule.recorded_by is distinct from v_admin
    or v_rule.recorded_at is distinct from now()
  then
    raise exception 'the first Pauschale was recorded as %', to_jsonb(v_rule);
  end if;

  -- The same amount again is refused; 125,50 € per shift from July records the amount before.
  begin
    perform public.save_standby_allowance_rule(v_admin, v_org, 10000, 'week', '2026-06-01', 1);
    raise exception 'the amount in force was saved again';
  exception when others then
    if sqlerrm is distinct from 'standby_allowance_unchanged' then raise; end if;
  end;
  perform public.save_standby_allowance_rule(v_admin, v_org, 12550, 'shift', '2026-07-01', 1);
  select * into strict v_rule from public.standby_allowance_rules
  where organization_id = v_org and effective_from = '2026-07-01';
  if v_rule.amount_cents is distinct from 12550 or v_rule.unit is distinct from 'shift'
    or v_rule.previous_amount_cents is distinct from 10000 or v_rule.previous_unit is distinct from 'week'
  then
    raise exception 'the change from July was recorded as %', to_jsonb(v_rule);
  end if;

  -- Switched off from August, with the amount before.
  perform public.save_standby_allowance_rule(v_admin, v_org, null, null, '2026-08-01', 2);
  select * into strict v_rule from public.standby_allowance_rules
  where organization_id = v_org and effective_from = '2026-08-01';
  if v_rule.amount_cents is not null or v_rule.unit is not null
    or v_rule.previous_amount_cents is distinct from 12550 or v_rule.previous_unit is distinct from 'shift'
  then
    raise exception 'switching off was recorded as %', to_jsonb(v_rule);
  end if;
end;
$$;

reset role;

do $$
declare
  v_org constant uuid := '68400000-0000-4000-8000-000000000010';
  v_admin constant uuid := '68400000-0000-4000-8000-000000000001';
  v_order_lock constant bigint := hashtextextended(v_org::text || ':p1-23-period-order', 0);
begin
  -- The save holds the period-order lock until commit: a close of any month waits for it.
  if not exists (
    select 1 from pg_catalog.pg_locks lock_row
    where lock_row.locktype = 'advisory' and lock_row.pid = pg_backend_pid() and lock_row.objsubid = 1
      and ((lock_row.classid::bigint << 32) | lock_row.objid::bigint) = v_order_lock
  ) then
    raise exception 'a Pauschale save does not hold the period-order lock';
  end if;
  -- The ledger itself refuses an amount without a unit and a unit without an amount.
  begin
    insert into public.standby_allowance_rules (organization_id, effective_from, amount_cents, unit)
    values (v_org, '2037-01-01', 10000, null);
    raise exception 'the ledger took an amount without a unit';
  exception when check_violation then null;
  end;
  begin
    insert into public.standby_allowance_rules (organization_id, effective_from, amount_cents, unit)
    values (v_org, '2037-01-01', null, 'week');
    raise exception 'the ledger took a unit without an amount';
  exception when check_violation then null;
  end;
  -- Also postgres, a writer past every grant, cannot start a Pauschale in a closed period.
  begin
    insert into public.standby_allowance_rules (organization_id, effective_from, amount_cents, unit, recorded_by)
    values (v_org, '2026-03-31', 10000, 'week', v_admin);
    raise exception 'a direct Pauschale inside a closed period was saved';
  exception when sqlstate 'WFP01' then null;
  end;
  -- Neither the browser nor the server's role reads past the grants: only the server reads.
  if has_table_privilege('authenticated', 'public.standby_allowance_rules', 'select')
    or has_table_privilege('anon', 'public.standby_allowance_rules', 'select')
    or not has_table_privilege('service_role', 'public.standby_allowance_rules', 'select')
  then
    raise exception 'the Pauschale history has the wrong read grants';
  end if;
  if has_function_privilege('authenticated', 'public.save_standby_allowance_rule(uuid, uuid, integer, text, date, integer)', 'execute')
    or has_function_privilege('anon', 'public.save_standby_allowance_rule(uuid, uuid, integer, text, date, integer)', 'execute')
    or has_function_privilege('authenticated', 'public.read_on_call_coverage(uuid, timestamptz, timestamptz, timestamptz)', 'execute')
    or has_function_privilege('anon', 'public.read_on_call_coverage(uuid, timestamptz, timestamptz, timestamptz)', 'execute')
    or not has_function_privilege('service_role', 'public.read_on_call_coverage(uuid, timestamptz, timestamptz, timestamptz)', 'execute')
  then
    raise exception 'the Pauschale functions have the wrong execute grants';
  end if;
end;
$$;

-- A shift's history row takes the period-order lock shared and is stamped once it holds it:
-- a close either waits for the write or reads it as recorded after its closed_at.
do $$
declare
  v_org constant uuid := '68400000-0000-4000-8000-000000000010';
  v_stamped timestamptz;
begin
  insert into public.on_call_shifts (id, organization_id, starts_at, ends_at) values
    ('68400000-0000-4000-8000-000000000100', v_org, now() + interval '1 day', now() + interval '2 days');
  insert into public.on_call_shift_events (
    organization_id, shift_id, kind, version, starts_at, ends_at, handover_note, member_ids
  ) values (v_org, '68400000-0000-4000-8000-000000000100', 'planned', 1,
    now() + interval '1 day', now() + interval '2 days', '', '{}')
  returning created_at into v_stamped;
  if v_stamped <= now() then
    raise exception 'a shift history row kept its transaction''s start % as its stamp', v_stamped;
  end if;
  -- A handover writes two rows in one transaction: both carry the same stamp, so no close splits them.
  if (
    with second as (
      insert into public.on_call_shift_events (
        organization_id, shift_id, kind, version, starts_at, ends_at, handover_note, member_ids
      ) values (v_org, '68400000-0000-4000-8000-000000000100', 'changed', 2,
        now() + interval '1 day', now() + interval '2 days', '', '{}')
      returning created_at
    ) select created_at from second
  ) is distinct from v_stamped then
    raise exception 'a second history row of one transaction got another stamp than %', v_stamped;
  end if;
  if not exists (
    select 1 from pg_catalog.pg_locks lock_row
    where lock_row.locktype = 'advisory' and lock_row.pid = pg_backend_pid()
      and lock_row.mode = 'ShareLock' and lock_row.objsubid = 1
      and ((lock_row.classid::bigint << 32) | lock_row.objid::bigint)
        = hashtextextended(v_org::text || ':p1-23-period-order', 0)
  ) then
    raise exception 'a shift history row does not hold the period-order lock shared';
  end if;
end;
$$;

-- The on-call coverage as the history recorded it at the close (2037-11-02 08:00 UTC).
insert into public.on_call_shifts (id, organization_id, starts_at, ends_at, label, cancelled_at) values
-- Max's week across the month end, its people changed after the close.
('68400000-0000-4000-8000-000000000101', '68400000-0000-4000-8000-000000000010',
  '2037-10-26 07:00+00', '2037-11-02 07:00+00', null, null),
-- Planned in October, cancelled before the close.
('68400000-0000-4000-8000-000000000102', '68400000-0000-4000-8000-000000000010',
  '2037-10-12 07:00+00', '2037-10-19 07:00+00', null, now()),
-- Moved out of October before the close.
('68400000-0000-4000-8000-000000000103', '68400000-0000-4000-8000-000000000010',
  '2037-12-07 07:00+00', '2037-12-14 07:00+00', null, null),
-- Planned into October only after the close.
('68400000-0000-4000-8000-000000000104', '68400000-0000-4000-8000-000000000010',
  '2037-10-05 07:00+00', '2037-11-04 07:00+00', null, null),
-- Another organization's shift in October.
('68400000-0000-4000-8000-000000000105', '68400000-0000-4000-8000-000000000011',
  '2037-10-05 07:00+00', '2037-10-12 07:00+00', null, null);
insert into public.on_call_shift_events (
  organization_id, shift_id, kind, version, starts_at, ends_at, handover_note, cancelled_at, member_ids, created_at
) values
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000101', 'planned', 1,
  '2037-10-26 07:00+00', '2037-11-02 07:00+00', '', null,
  array['68400000-0000-4000-8000-0000000000a1']::uuid[], '2037-10-01 08:00+00'),
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000101', 'changed', 2,
  '2037-10-26 07:00+00', '2037-11-02 07:00+00', '', null,
  array['68400000-0000-4000-8000-0000000000a2']::uuid[], '2037-11-02 09:00+00'),
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000102', 'planned', 1,
  '2037-10-12 07:00+00', '2037-10-19 07:00+00', '', null,
  array['68400000-0000-4000-8000-0000000000a1']::uuid[], '2037-10-01 08:00+00'),
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000102', 'cancelled', 2,
  '2037-10-12 07:00+00', '2037-10-19 07:00+00', '', '2037-10-02 08:00+00',
  array['68400000-0000-4000-8000-0000000000a1']::uuid[], '2037-10-02 08:00+00'),
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000103', 'planned', 1,
  '2037-10-19 07:00+00', '2037-10-26 07:00+00', '', null,
  array['68400000-0000-4000-8000-0000000000a1']::uuid[], '2037-10-01 08:00+00'),
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000103', 'changed', 2,
  '2037-12-07 07:00+00', '2037-12-14 07:00+00', '', null,
  array['68400000-0000-4000-8000-0000000000a1']::uuid[], '2037-10-03 08:00+00'),
('68400000-0000-4000-8000-000000000010', '68400000-0000-4000-8000-000000000104', 'planned', 1,
  '2037-10-05 07:00+00', '2037-11-04 07:00+00', '', null,
  array['68400000-0000-4000-8000-0000000000a2']::uuid[], '2037-11-03 08:00+00'),
('68400000-0000-4000-8000-000000000011', '68400000-0000-4000-8000-000000000105', 'planned', 1,
  '2037-10-05 07:00+00', '2037-10-12 07:00+00', '', null,
  array['68400000-0000-4000-8000-0000000000a3']::uuid[], '2037-10-01 08:00+00');

set local role service_role;

do $$
declare
  v_coverage jsonb;
begin
  select jsonb_agg(jsonb_build_array(coverage.shift_id, coverage.member_ids) order by coverage.shift_id)
  into v_coverage
  from public.read_on_call_coverage('68400000-0000-4000-8000-000000000010',
    '2037-09-30 22:00+00', '2037-10-31 23:00+00', '2037-11-02 08:00+00') coverage;
  if v_coverage is distinct from jsonb_build_array(jsonb_build_array(
    '68400000-0000-4000-8000-000000000101', jsonb_build_array('68400000-0000-4000-8000-0000000000a1')))
  then
    raise exception 'October''s coverage as of its close reads %', v_coverage;
  end if;
  -- Read later, the later writes show: Max's week names Erika, and the shift planned after the close.
  select jsonb_agg(jsonb_build_array(coverage.shift_id, coverage.member_ids) order by coverage.shift_id)
  into v_coverage
  from public.read_on_call_coverage('68400000-0000-4000-8000-000000000010',
    '2037-09-30 22:00+00', '2037-10-31 23:00+00', '2037-12-31 00:00+00') coverage;
  if v_coverage is distinct from jsonb_build_array(
    jsonb_build_array('68400000-0000-4000-8000-000000000101', jsonb_build_array('68400000-0000-4000-8000-0000000000a2')),
    jsonb_build_array('68400000-0000-4000-8000-000000000104', jsonb_build_array('68400000-0000-4000-8000-0000000000a2')))
  then
    raise exception 'October''s coverage read now reads %', v_coverage;
  end if;
end;
$$;

rollback;
