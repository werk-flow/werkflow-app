-- Bereitschaftspauschale (werk-flow/werkflow-planning#684): an organization
-- pays a flat amount per covered standby week or per standby shift, and the
-- payroll export of a closed period carries it per person under its own
-- Lohnart. The counting rule lives in lib/time-accounts/standby-allowance.ts.
--
-- 1. payroll_mapping_value_kind gains standby_allowance: the Pauschale's
--    Lohnart is one more code of the payroll mapping. reserve_payroll_export
--    no longer requires every enum value, so a mapping saved before this
--    release still exports; the export requires the code only when it
--    carries a Pauschale (lib/time-accounts/payroll-export-rows.ts).
-- 2. standby_allowance_rules: the append-only history of the setting. Each
--    row applies from its start date until a later one; on the same start
--    date the later recorded one wins. A row records who saved it, when, and
--    the amount and unit in force on that date before it. A row without an
--    amount switches the Pauschale off; an organization without a row has
--    none.
-- 3. save_standby_allowance_rule, the only writer: Admin only, only a real
--    change. A trigger refuses a start in or before a closed period after
--    taking the organization's period-order lock, which a close and a reopen
--    take first: the amount of every date in a closed period is fixed, so a
--    re-export of an old period pays that period's amount.
-- 4. read_on_call_coverage: the on-call shifts as their history recorded them
--    at an instant. The export reads them as of the period's close, so a shift
--    changed after the close never changes what a re-export of that close
--    version counts. A history row is stamped after it takes the
--    organization's period-order lock shared, the lock a close takes
--    exclusively first: a row stamped at or before a close's closed_at
--    committed before that close did, and every later row is stamped after it.
-- 5. reserve_payroll_export refuses the previous release's generator
--    (p1-23-v1), which writes no Pauschale, for a period a Pauschale reaches.
--
-- Expand-only: a new enum value, new objects, a reserve check that refuses
-- less for every period without a Pauschale, and a history stamp a few
-- microseconds later than its transaction's start. Not rollback-safe for one
-- case: after an Instant Rollback the previous release cannot export a closed
-- period a Pauschale reaches (export_generator_outdated); it fails instead of
-- leaving the Pauschale out, until the roll-forward. Nothing stored changes.
--
-- Prevention: Tier 1 (ledger guard, grants, the function's checks, the
-- closed-period trigger), Tier 2 supabase/tests/standby_allowance_rules.sql.

-- 1. The Pauschale's Lohnart.
alter type public.payroll_mapping_value_kind add value if not exists 'standby_allowance';

-- 2. The setting's history.
create table public.standby_allowance_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  effective_from date not null,
  -- Null switches the Pauschale off from effective_from on.
  amount_cents integer,
  unit text,
  -- The amount and unit in force on effective_from before this row; null where none was.
  previous_amount_cents integer,
  previous_unit text,
  -- Null once the Admin's account is deleted: the change stays, the person does not.
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  -- Both null, or both set: a CHECK passes on NULL, so each branch names its nulls.
  constraint standby_allowance_rules_amount_check check (
    (amount_cents is null and unit is null)
    or (amount_cents is not null and unit is not null
      and amount_cents between 1 and 1000000 and unit in ('week', 'shift'))
  ),
  constraint standby_allowance_rules_previous_check check (
    (previous_amount_cents is null and previous_unit is null)
    or (previous_amount_cents is not null and previous_unit is not null
      and previous_amount_cents between 1 and 1000000 and previous_unit in ('week', 'shift'))
  )
);

create index standby_allowance_rules_organization_idx
  on public.standby_allowance_rules (organization_id, effective_from, recorded_at);
create index standby_allowance_rules_recorded_by_fk_idx
  on public.standby_allowance_rules (recorded_by);

create trigger guard_event_ledger_history before update or delete on public.standby_allowance_rules
  for each row execute function app_private.guard_event_ledger_history();

-- 3. A change applies to every date from its start: none may lie in a closed
-- period (WFP01 period_closed). The period-order lock first, as a close and a
-- reopen take it, so no close commits between this check and this insert.
create function app_private.refuse_standby_allowance_in_closed_period()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text || ':p1-23-period-order', 0));
  perform app_private.assert_time_facts_period_open(new.organization_id, new.effective_from, 'infinity'::date);
  return new;
end;
$$;

revoke all on function app_private.refuse_standby_allowance_in_closed_period()
  from public, anon, authenticated, service_role;

create trigger refuse_standby_allowance_in_closed_period before insert on public.standby_allowance_rules
  for each row execute function app_private.refuse_standby_allowance_in_closed_period();

-- Server-only: the settings and the export read it with the server's role;
-- the save function below is its only writer.
alter table public.standby_allowance_rules enable row level security;
revoke all on table public.standby_allowance_rules from public, anon, authenticated, service_role;
grant select on table public.standby_allowance_rules to service_role;

create function public.save_standby_allowance_rule(
  p_actor_id uuid,
  p_organization_id uuid,
  p_amount_cents integer,
  p_unit text,
  p_effective_from date,
  p_expected_rule_count integer
)
returns void
language plpgsql
-- Definer, as save_standby_working_time_rule: the Admin check
-- (is_p1_23_org_admin) is an RLS helper service_role cannot run, and the
-- history grants service_role no write. Only service_role executes this
-- function, it checks the actor's role in the organization itself, and its
-- search_path is empty.
security definer
set search_path to ''
as $$
declare
  v_previous_amount integer;
  v_previous_unit text;
begin
  if p_actor_id is null or p_organization_id is null or p_effective_from is null
    or p_expected_rule_count is null
    or (p_amount_cents is null) <> (p_unit is null)
    or (p_amount_cents is not null
      and (p_amount_cents not between 1 and 1000000 or p_unit not in ('week', 'shift')))
  then
    raise exception 'invalid_input';
  end if;

  -- One change at a time per organization, so the count below and the value
  -- in force stay true until this one commits.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':standby_allowance', 0));
  if not app_private.is_p1_23_org_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if (
    select count(*) from public.standby_allowance_rules rule
    where rule.organization_id = p_organization_id
  ) <> p_expected_rule_count then
    raise exception 'settings_changed';
  end if;
  -- A bound under PostgREST's 1,000-row cap, so every reader gets the whole
  -- history in one read (lib/conventions/unpaged-reads.test.ts).
  if p_expected_rule_count >= 500 then
    raise exception 'standby_allowance_history_full';
  end if;

  -- The row in force on the start date: the latest start on or before it,
  -- the later recorded one on the same start (lib/time-accounts/standby-allowance.ts).
  select rule.amount_cents, rule.unit into v_previous_amount, v_previous_unit
  from public.standby_allowance_rules rule
  where rule.organization_id = p_organization_id and rule.effective_from <= p_effective_from
  order by rule.effective_from desc, rule.recorded_at desc, rule.id desc
  limit 1;
  if v_previous_amount is not distinct from p_amount_cents and v_previous_unit is not distinct from p_unit then
    raise exception 'standby_allowance_unchanged';
  end if;

  insert into public.standby_allowance_rules (
    organization_id, effective_from, amount_cents, unit, previous_amount_cents, previous_unit, recorded_by
  ) values (
    p_organization_id, p_effective_from, p_amount_cents, p_unit, v_previous_amount, v_previous_unit,
    p_actor_id
  );

  -- Open settings pages reload on this table's change.
  update public.organization_settings settings
  set updated_at = now()
  where settings.organization_id = p_organization_id;
end;
$$;

revoke all on function public.save_standby_allowance_rule(uuid, uuid, integer, text, date, integer)
  from public, anon, authenticated;
grant execute on function public.save_standby_allowance_rule(uuid, uuid, integer, text, date, integer)
  to service_role;

-- 4. The on-call shifts that overlap [p_from, p_until), each in the state of
-- its latest history row recorded at or before p_as_of; a shift cancelled by
-- then covers nothing. Every write of a shift appends its whole state to
-- on_call_shift_events, a ledger, so the answer for a past instant never
-- changes. A shift is read through all its rows, so one moved out of the
-- window by its latest row stays out.
create function public.read_on_call_coverage(
  p_organization_id uuid,
  p_from timestamptz,
  p_until timestamptz,
  p_as_of timestamptz
)
returns table (shift_id uuid, starts_at timestamptz, ends_at timestamptz, member_ids uuid[])
language sql
stable
security invoker
set search_path to ''
as $$
  select latest.shift_id, latest.starts_at, latest.ends_at, latest.member_ids
  from (
    select distinct on (event.shift_id)
      event.shift_id, event.starts_at, event.ends_at, event.cancelled_at, event.member_ids
    from public.on_call_shift_events event
    where event.organization_id = p_organization_id
      and event.created_at <= p_as_of
      and event.shift_id in (
        select candidate.shift_id
        from public.on_call_shift_events candidate
        where candidate.organization_id = p_organization_id
          and candidate.created_at <= p_as_of
          and candidate.starts_at < p_until
          and candidate.ends_at > p_from
      )
    order by event.shift_id, event.version desc, event.created_at desc, event.id desc
  ) latest
  where latest.cancelled_at is null and latest.starts_at < p_until and latest.ends_at > p_from
  order by latest.starts_at, latest.shift_id;
$$;

revoke all on function public.read_on_call_coverage(uuid, timestamptz, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.read_on_call_coverage(uuid, timestamptz, timestamptz, timestamptz)
  to service_role;

-- A shift write and a close of the same organization meet at the period-order
-- lock: the write takes it shared, the close exclusively. Every history row
-- of one write is stamped with the instant its transaction first held the
-- lock, so a handover's two rows never fall on two sides of a close. A stamp
-- at or before a close's closed_at (the close transaction's start) means the
-- write held the lock before the close asked for it, so the close waited for
-- the write's commit and every export of that close version reads its rows.
-- Any other write is stamped after closed_at, so no export of that version
-- reads it.
create function app_private.stamp_on_call_event_after_closes()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_held text := current_setting('werkflow.on_call_event_stamp', true);
  v_stamp timestamptz;
begin
  if v_held like new.organization_id::text || '|%' then
    v_stamp := split_part(v_held, '|', 2)::timestamptz;
  else
    perform pg_advisory_xact_lock_shared(hashtextextended(new.organization_id::text || ':p1-23-period-order', 0));
    v_stamp := clock_timestamp();
    perform set_config('werkflow.on_call_event_stamp', new.organization_id::text || '|' || v_stamp::text, true);
  end if;
  new.created_at := greatest(new.created_at, v_stamp);
  return new;
end;
$$;

revoke all on function app_private.stamp_on_call_event_after_closes()
  from public, anon, authenticated, service_role;

create trigger stamp_on_call_event_after_closes before insert on public.on_call_shift_events
  for each row execute function app_private.stamp_on_call_event_after_closes();

-- 1. and 5. The reserve function of 20261004140300_recover_failed_payroll_exports.sql,
-- with standby_allowance optional (a mapping version from before this release
-- has no code for it) and the previous generator refused where a Pauschale
-- reaches the period. Everything else is unchanged.
create or replace function public.reserve_payroll_export(
  p_actor_id uuid,
  p_organization_id uuid,
  p_period_id uuid,
  p_mapping_version_id uuid,
  p_generator_version text,
  p_content_fingerprint text,
  p_supersedes_export_id uuid,
  p_operation_id uuid,
  p_request_hash text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare period_record public.time_periods%rowtype; export_id uuid; next_version integer;
begin
  if not app_private.is_p1_23_org_manager(p_organization_id, p_actor_id) then raise exception 'forbidden'; end if;
  select id into export_id from public.payroll_exports where organization_id = p_organization_id and operation_id = p_operation_id;
  if found then
    if not exists (select 1 from public.payroll_exports where id = export_id and request_hash = p_request_hash)
      then raise exception 'operation_id_conflict'; end if;
    return export_id;
  end if;
  select * into period_record from public.time_periods where id = p_period_id and organization_id = p_organization_id;
  if not found or period_record.state <> 'closed' then raise exception 'period_not_closed'; end if;
  if not exists (select 1 from public.payroll_mapping_versions where id = p_mapping_version_id and organization_id = p_organization_id)
    then raise exception 'mapping_not_found'; end if;
  if exists (
    select 1 from public.time_period_employee_results result
    where result.calculation_id = period_record.current_calculation_id and not exists (
      select 1 from public.payroll_employee_mappings mapping
      where mapping.mapping_version_id = p_mapping_version_id and mapping.employee_record_id = result.employee_record_id
    )
  ) then raise exception 'missing_employee_mapping'; end if;
  if exists (
    select required.value_kind, required.activity_kind
    from (
      select value_kind, null::public.time_segment_kind as activity_kind
      from unnest(enum_range(null::public.payroll_mapping_value_kind)) value_kind
      where value_kind::text not in ('credited_activity', 'standby_allowance')
      union all
      select 'credited_activity'::public.payroll_mapping_value_kind, activity_kind
      from unnest(enum_range(null::public.time_segment_kind)) activity_kind
    ) required
    where not exists (
      select 1 from public.payroll_code_mappings mapping
      where mapping.mapping_version_id = p_mapping_version_id
        and mapping.value_kind = required.value_kind
        and mapping.activity_kind is not distinct from required.activity_kind
    )
  ) then raise exception 'missing_code_mapping'; end if;
  -- 5. The previous release's generator writes no Pauschale: refused for a
  -- period an enabled Pauschale reaches, so it never publishes an export
  -- without money the period owes. A rule reaches the period when it starts
  -- on or before its end and no later rule replaces it by its first day in
  -- the period, the later of its start and the period's.
  if p_generator_version = 'p1-23-v1' and exists (
    select 1 from public.standby_allowance_rules rule
    where rule.organization_id = p_organization_id
      and rule.amount_cents is not null
      and rule.effective_from <= period_record.period_end_date
      and not exists (
        select 1 from public.standby_allowance_rules later
        where later.organization_id = p_organization_id
          and later.effective_from <= greatest(rule.effective_from, period_record.period_start_date)
          and (later.effective_from, later.recorded_at, later.id) > (rule.effective_from, rule.recorded_at, rule.id)
      )
  ) then raise exception 'export_generator_outdated'; end if;

  with abandoned as (
    update public.payroll_exports abandoned_export
    set state = 'failed', failure_reason = 'generation_abandoned', updated_at = now()
    where abandoned_export.organization_id = p_organization_id
      and abandoned_export.period_id = p_period_id
      and abandoned_export.state in ('requested', 'generating')
      and abandoned_export.updated_at < now() - interval '15 minutes'
    returning abandoned_export.id
  )
  insert into public.payroll_export_events (organization_id, export_id, event_type, operation_id, actor_id,
    event_payload)
  select p_organization_id, abandoned.id, 'failed', gen_random_uuid(), p_actor_id,
    jsonb_build_object('failure_reason', 'generation_abandoned')
  from abandoned;

  select coalesce(max(version), 0) + 1 into next_version from public.payroll_exports
    where close_version_id = period_record.current_close_version_id;
  export_id := gen_random_uuid();
  insert into public.payroll_exports (
    id, organization_id, period_id, close_version_id, mapping_version_id,
    operation_id, request_hash, version, state, generator_version,
    content_fingerprint, supersedes_export_id, requested_by
  ) values (export_id, p_organization_id, p_period_id, period_record.current_close_version_id,
    p_mapping_version_id, p_operation_id, p_request_hash, next_version, 'generating',
    p_generator_version, p_content_fingerprint, p_supersedes_export_id, p_actor_id);
  insert into public.payroll_export_events (organization_id, export_id, event_type, operation_id, actor_id)
    values (p_organization_id, export_id, 'generating', gen_random_uuid(), p_actor_id);
  return export_id;
end;
$$;
