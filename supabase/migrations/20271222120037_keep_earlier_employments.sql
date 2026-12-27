-- A return after an exit keeps the earlier employment (werk-flow/werkflow-planning#1249).
--
-- A record holds one entry and one exit date. „Eintritt planen“ overwrote both, so the
-- months of the first employment lost their targets. „Beschäftigung reaktivieren“
-- only cleared the exit date, so the person owed hours for the time they were away.
--
-- 1. employee_earlier_employments holds the days of each employment that a return
--    closed. A person was employed on a day when the record's own dates or one of
--    these rows cover it. "Is this person employed today" still reads the record.
-- 2. set_personnel_employment_transition writes the row when a return begins after
--    the exit, and a reactivation then sets the entry date to the return day, as a
--    planned return does. A return on or before the exit date keeps the entry date and
--    only clears the exit date. Withdrawing a planned return deletes the row again. An
--    exit and a return delete the rows that begin inside the employment they close, or
--    contain it. Each step's history entry also names the entry and exit date from
--    before it. The rest of the function is
--    20271204110013_count_the_other_holders_after_the_wait.sql.
-- 3. prepare_time_period and its base function count a month's people with both, and
--    the first refuses a result that missed an earlier employment, as the previous
--    release's would. The rest is
--    20260901132000_finalize_p1_23_release_invariants.sql and
--    20260901129000_harden_p1_23_period_integrity.sql.
-- 4. compute_p1_23_source_fingerprint covers the rows of a month, so a close refuses
--    when one was added, corrected or removed since the preparation. A month without a
--    row keeps its fingerprint. The rest is
--    20271222120016_count_corrections_that_take_time_out_of_a_month.sql.
--
-- The table has no closed-period guard: entry and exit dates are facts the office may
-- record for a closed month too, and that month keeps its numbers.
--
-- Expand only: a new table and a new function; the four replaced ones keep their
-- signature, result and grants. No backfill: the history holds the earlier steps.
--
-- Prevention: Tier 1 (the app's employment type requires the earlier employments),
-- Tier 2 supabase/tests/earlier_employments.sql.

create table public.employee_earlier_employments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  employee_record_id uuid not null,
  -- Null when the record held no entry date: employed since ever.
  first_day date,
  last_day date not null,
  created_at timestamptz not null default now(),
  constraint employee_earlier_employments_employee_org_fkey
    foreign key (employee_record_id, organization_id)
    references public.employee_records (id, organization_id) on delete cascade,
  constraint employee_earlier_employments_last_day_unique unique (employee_record_id, last_day),
  constraint employee_earlier_employments_days_in_order check (first_day <= last_day)
);
create index employee_earlier_employments_org_employee_record_idx
  on public.employee_earlier_employments (organization_id, employee_record_id);

-- Only the server reads it, and only the step function below writes it.
alter table public.employee_earlier_employments enable row level security;
revoke all on table public.employee_earlier_employments from public, anon, authenticated, service_role;
grant select on table public.employee_earlier_employments to service_role;

-- The people of an organization who were employed on at least one of these days.
create function app_private.employee_records_employed_between(
  p_organization_id uuid, p_first_day date, p_last_day date
)
returns table (employee_record_id uuid)
language sql stable security invoker set search_path = '' as $$
  select employee.id
  from public.employee_records employee
  where employee.organization_id = p_organization_id
    and (
      (coalesce(employee.entry_date, p_first_day) <= p_last_day
        and coalesce(employee.exit_date, p_last_day) >= p_first_day)
      or exists (
        select 1 from public.employee_earlier_employments earlier
        where earlier.employee_record_id = employee.id
          and earlier.organization_id = employee.organization_id
          and coalesce(earlier.first_day, p_first_day) <= p_last_day
          and earlier.last_day >= p_first_day
      )
    );
$$;
revoke all on function app_private.employee_records_employed_between(uuid, date, date)
  from public, anon, authenticated, service_role;

create or replace function public.set_personnel_employment_transition(
  p_actor_id uuid,
  p_organization_id uuid,
  p_employee_record_id uuid,
  p_expected_version bigint,
  p_transition_kind public.personnel_employment_transition_kind,
  p_effective_on date,
  p_reason text,
  p_unresolved_work jsonb,
  p_operation_id uuid,
  p_request_hash text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  lifecycle public.personnel_employment_lifecycles;
  employee public.employee_records;
  baseline_state public.personnel_employment_state;
  target_state public.personnel_employment_state;
  result_id uuid;
  new_version bigint;
  has_stranded_responsibility boolean;
  restored_entry date;
  restored_exit date;
  today date;
  has_begun boolean;
  returns_after_exit boolean;
  keeps_entry boolean;
  closed_on date;
begin
  -- The actor's role first: a replay answers only an Admin too.
  if not app_private.p1_24_is_admin(p_organization_id, p_actor_id) then raise exception 'forbidden'; end if;
  result_id := app_private.p1_24_assert_replay(p_organization_id, p_operation_id, p_request_hash);
  if result_id is not null then return result_id; end if;
  if p_effective_on is null or nullif(btrim(p_reason), '') is null
     or jsonb_typeof(coalesce(p_unresolved_work, '[]'::jsonb)) <> 'array'
  then raise exception 'invalid_transition'; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':p1-24-employment:' || p_employee_record_id::text, 0
  ));
  -- Read after the wait, so the due promotion and every date check below use one date.
  today := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  -- A duplicate that waited for the lock answers with what the first one recorded.
  result_id := app_private.p1_24_assert_replay(p_organization_id, p_operation_id, p_request_hash);
  if result_id is not null then return result_id; end if;
  select * into employee from public.employee_records
  where id = p_employee_record_id and organization_id = p_organization_id;
  if employee.id is null then raise exception 'employee_record_not_found'; end if;
  select * into lifecycle from public.personnel_employment_lifecycles
  where employee_record_id = p_employee_record_id for update;

  if lifecycle.id is not null and lifecycle.scheduled_for is not null
     and lifecycle.scheduled_for <= today then
    update public.personnel_employment_lifecycles set
      state = scheduled_state,
      state_effective_on = scheduled_for,
      scheduled_state = null,
      scheduled_for = null,
      replaced_entry_date = null,
      replaced_exit_date = null
    where id = lifecycle.id returning * into lifecycle;
  end if;
  if lifecycle.id is null then
    if coalesce(p_expected_version, 0) <> 0 then raise exception 'stale_version'; end if;
    baseline_state := case
      when employee.entry_date is not null and employee.entry_date > today then 'planned'
      when employee.exit_date is not null and employee.exit_date <= today then 'exited'
      else 'active'
    end;
  else
    if p_expected_version is distinct from lifecycle.version then raise exception 'stale_version'; end if;
    baseline_state := lifecycle.state;
  end if;

  target_state := case p_transition_kind
    when 'plan_start' then 'active'::public.personnel_employment_state
    when 'start' then 'active'::public.personnel_employment_state
    when 'record_notice' then 'notice'::public.personnel_employment_state
    when 'plan_exit' then 'exited'::public.personnel_employment_state
    when 'mark_inactive' then 'inactive'::public.personnel_employment_state
    when 'exit' then 'exited'::public.personnel_employment_state
    when 'reverse' then 'active'::public.personnel_employment_state
    when 'reactivate' then 'active'::public.personnel_employment_state
    when 'cancel_scheduled' then baseline_state
  end;
  if p_transition_kind = 'cancel_scheduled'
     and (lifecycle.id is null or lifecycle.scheduled_state is null)
  then raise exception 'no_scheduled_transition'; end if;
  if p_transition_kind in ('plan_start', 'plan_exit')
     and p_effective_on <= today
  then raise exception 'future_effective_date_required'; end if;
  if p_transition_kind in ('start', 'mark_inactive', 'exit', 'reactivate')
     and p_effective_on > today
  then raise exception 'immediate_effective_date_required'; end if;

  -- Withdrawing a planned return restores an exit date, which ends the person's holding too.
  if target_state in ('inactive', 'exited')
     or (p_transition_kind = 'cancel_scheduled' and lifecycle.scheduled_state = 'active'
         and lifecycle.replaced_exit_date is not null)
  then
    if employee.user_id is not null and exists (
      select 1 from public.organizations organization
      where organization.id = p_organization_id and organization.admin_id = employee.user_id
    ) then raise exception 'organization_owner_protected'; end if;
    perform pg_advisory_xact_lock(
      hashtextextended(p_organization_id::text || ':responsibility-holders', 0)
    );
    select exists (
      with latest as (
        select distinct on (configuration.responsibility)
          configuration.id, configuration.mode
        from public.organization_responsibility_configurations configuration
        where configuration.organization_id = p_organization_id
          and configuration.effective_from <= clock_timestamp()
        order by configuration.responsibility, configuration.effective_from desc,
          configuration.created_at desc, configuration.id desc
      )
      select 1
      from latest
      join public.organization_responsibility_assignments assignment
        on assignment.configuration_id = latest.id
      where latest.mode = 'selected'
        and assignment.employee_record_id = p_employee_record_id
        and not exists (
          select 1
          from public.organization_responsibility_assignments other_assignment
          join public.employee_records other_record
            on other_record.id = other_assignment.employee_record_id
          join public.organization_members other_member
            on other_member.organization_id = other_record.organization_id
           and other_member.user_id = other_record.user_id
          where other_assignment.configuration_id = latest.id
            and other_assignment.employee_record_id <> p_employee_record_id
            and other_record.exit_date is null
            -- Only a holder who can approve counts, as in the approval checks.
            and app_private.p1_24_has_effective_access(
              other_record.organization_id, other_record.user_id, p_at => pg_catalog.clock_timestamp()
            )
        )
    ) into has_stranded_responsibility;
    if has_stranded_responsibility then raise exception 'last_responsibility_holder'; end if;
  end if;

  -- The dates are snapshotted and written under the record's row lock, taken
  -- after the organization lock, so an edit of the record cannot fall between.
  select * into employee from public.employee_records
  where id = p_employee_record_id for update;

  restored_entry := employee.entry_date;
  restored_exit := employee.exit_date;
  -- A second plan and a start replace a planned return, so they go on from the dates
  -- that its withdrawal restores.
  if p_transition_kind = 'cancel_scheduled'
     or (p_transition_kind in ('plan_start', 'start')
         and lifecycle.scheduled_state = 'active' and employee.exit_date is null)
  then
    -- Each date returns only while it still holds what the plan wrote; one the
    -- office changed since stays.
    if lifecycle.scheduled_state = 'active'
       and employee.entry_date is not distinct from lifecycle.scheduled_for then
      restored_entry := lifecycle.replaced_entry_date;
    end if;
    if (lifecycle.scheduled_state = 'exited'
        and employee.exit_date is not distinct from lifecycle.scheduled_for)
       or (lifecycle.scheduled_state = 'active' and employee.exit_date is null) then
      restored_exit := lifecycle.replaced_exit_date;
    end if;
    -- An earlier exit that an edited entry date has overtaken does not return.
    if restored_exit < restored_entry and restored_exit is distinct from employee.exit_date then
      restored_exit := null;
    end if;
  end if;
  if p_transition_kind = 'cancel_scheduled' then
    -- An earlier entry after an exit date the office set since cannot return
    -- either: the plan stays until the office corrects the dates.
    if restored_exit < restored_entry then raise exception 'withdrawal_dates_conflict'; end if;
    -- The state follows the restored dates, as for a record without a
    -- lifecycle: an exit date of today or earlier is an exit.
    if restored_exit <= today then target_state := 'exited'; end if;
  end if;

  -- A return after the exit begins another employment. A return on or before the
  -- exit day only takes the exit back, so the dates go on as one employment. An
  -- employment that has not begun, or begins after the chosen day, is replaced.
  has_begun := coalesce(restored_entry <= least(today, p_effective_on), true);
  returns_after_exit := p_transition_kind in ('plan_start', 'start', 'reactivate')
    and has_begun and coalesce(restored_exit < p_effective_on, false);
  keeps_entry := p_transition_kind in ('plan_start', 'start')
    and has_begun and coalesce(restored_exit >= p_effective_on, false);
  closed_on := case
    when returns_after_exit then restored_exit
    when p_transition_kind = 'exit' then p_effective_on
  end;
  if closed_on is not null then
    -- A row that begins inside the employment this step closes, or contains it, holds
    -- its dates from before the office corrected them, or comes from a return recorded
    -- by mistake. A row that only reaches into it stays, or its earlier days are lost.
    delete from public.employee_earlier_employments earlier
    where earlier.employee_record_id = p_employee_record_id
      and earlier.organization_id = p_organization_id
      and coalesce(earlier.first_day, '-infinity') <= closed_on
      and (coalesce(earlier.first_day, '-infinity') >= coalesce(restored_entry, '-infinity')
        or earlier.last_day >= closed_on);
  end if;
  if returns_after_exit then
    insert into public.employee_earlier_employments(
      organization_id, employee_record_id, first_day, last_day
    ) values (
      p_organization_id, p_employee_record_id, restored_entry, restored_exit
    );
  elsif (p_transition_kind = 'cancel_scheduled' or keeps_entry) and lifecycle.scheduled_state = 'active' then
    -- The record's own dates describe the employment again that the replaced return
    -- had closed, so only that row goes. A later entry date that the office set since
    -- keeps it closed.
    delete from public.employee_earlier_employments earlier
    where earlier.employee_record_id = p_employee_record_id
      and earlier.organization_id = p_organization_id
      and earlier.last_day = lifecycle.replaced_exit_date
      and earlier.last_day >= coalesce(restored_entry, '-infinity');
  end if;

  if lifecycle.id is null then
    insert into public.personnel_employment_lifecycles(
      organization_id, employee_record_id, state, state_effective_on,
      scheduled_state, scheduled_for, replaced_entry_date, replaced_exit_date,
      version, created_by, updated_by
    ) values (
      p_organization_id, p_employee_record_id,
      case
        when p_transition_kind = 'plan_start' then 'planned'
        when p_transition_kind = 'plan_exit' then 'notice'
        else target_state
      end,
      case when p_transition_kind in ('plan_start', 'plan_exit') then
        today else p_effective_on end,
      case when p_transition_kind in ('plan_start', 'plan_exit') then target_state end,
      case when p_transition_kind in ('plan_start', 'plan_exit') then p_effective_on end,
      case when p_transition_kind = 'plan_start' then employee.entry_date end,
      case when p_transition_kind in ('plan_start', 'plan_exit') then employee.exit_date end,
      1, p_actor_id, p_actor_id
    ) returning * into lifecycle;
    new_version := 1;
  else
    new_version := lifecycle.version + 1;
    update public.personnel_employment_lifecycles set
      state = case
        when p_transition_kind = 'plan_start' then 'planned'
        when p_transition_kind = 'plan_exit' then 'notice'
        else target_state
      end,
      state_effective_on = case
        when p_transition_kind = 'cancel_scheduled' and target_state is distinct from state then restored_exit
        when p_transition_kind in ('plan_start', 'plan_exit', 'cancel_scheduled') then state_effective_on
        else p_effective_on
      end,
      scheduled_state = case when p_transition_kind in ('plan_start', 'plan_exit') then target_state end,
      scheduled_for = case when p_transition_kind in ('plan_start', 'plan_exit') then p_effective_on end,
      -- A second plan of the same step keeps the dates from before the first,
      -- unless the office changed the date on the record in between.
      replaced_entry_date = case when p_transition_kind = 'plan_start' then
        case when scheduled_state = 'active' and employee.entry_date is not distinct from scheduled_for
          then replaced_entry_date else employee.entry_date end end,
      replaced_exit_date = case
        when p_transition_kind = 'plan_exit' then
          case when scheduled_state = 'exited' and employee.exit_date is not distinct from scheduled_for
            then replaced_exit_date else employee.exit_date end
        when p_transition_kind = 'plan_start' then
          case when scheduled_state = 'active' and employee.exit_date is null
            then replaced_exit_date else employee.exit_date end
      end,
      version = new_version,
      updated_by = p_actor_id
    where id = lifecycle.id returning * into lifecycle;
  end if;

  if p_transition_kind in ('plan_start', 'start')
     or (p_transition_kind = 'reactivate' and returns_after_exit) then
    update public.employee_records set
      entry_date = case when keeps_entry then restored_entry else p_effective_on end,
      exit_date = null
    where id = p_employee_record_id;
  elsif p_transition_kind in ('plan_exit', 'exit') then
    update public.employee_records set exit_date = p_effective_on
    where id = p_employee_record_id;
  elsif p_transition_kind in ('reverse', 'reactivate') then
    update public.employee_records set exit_date = null where id = p_employee_record_id;
  elsif p_transition_kind = 'cancel_scheduled' then
    update public.employee_records set entry_date = restored_entry, exit_date = restored_exit
    where id = p_employee_record_id
      and (entry_date, exit_date) is distinct from (restored_entry, restored_exit);
  end if;

  insert into public.personnel_employment_transitions(
    organization_id, employment_lifecycle_id, employee_record_id, transition_kind,
    from_state, to_state, effective_on, reason, lifecycle_version,
    operation_id, request_hash, unresolved_work, actor_id
  ) values (
    p_organization_id, lifecycle.id, p_employee_record_id, p_transition_kind,
    baseline_state, target_state, p_effective_on, btrim(p_reason), new_version,
    p_operation_id, p_request_hash, coalesce(p_unresolved_work, '[]'::jsonb), p_actor_id
  );
  insert into public.employee_record_events(
    organization_id, employee_record_id, event_type, event_payload, created_by
  ) values (
    p_organization_id, p_employee_record_id, 'employment_transition',
    jsonb_build_object(
      'transitionKind', p_transition_kind, 'fromState', baseline_state,
      'toState', target_state, 'effectiveOn', p_effective_on,
      'lifecycleVersion', new_version, 'reason', btrim(p_reason),
      'unresolvedWork', coalesce(p_unresolved_work, '[]'::jsonb),
      'replacedEntryDate', employee.entry_date, 'replacedExitDate', employee.exit_date
    ), p_actor_id
  );
  perform app_private.p1_24_record_operation(
    p_organization_id, p_operation_id, p_request_hash,
    'employment_transition', lifecycle.id, p_actor_id
  );
  return lifecycle.id;
end;
$$;

create or replace function public.prepare_time_period_p1_23_base(
  p_actor_id uuid,
  p_organization_id uuid,
  p_period_start_date date,
  p_period_end_date date,
  p_source_fingerprint text,
  p_employee_results jsonb,
  p_daily_results jsonb,
  p_sources jsonb,
  p_findings jsonb,
  p_operation_id uuid,
  p_request_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  period_record public.time_periods%rowtype;
  calculation_id uuid := gen_random_uuid();
  calculation_version integer;
  prior_calculation_id uuid;
  current_fingerprint text;
  supplied_employee_count integer;
  expected_employee_count integer;
begin
  if not app_private.is_p1_23_org_manager(p_organization_id, p_actor_id) then raise exception 'forbidden'; end if;
  if p_request_hash !~ '^[0-9a-f]{64}$' or p_source_fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'invalid_fingerprint'; end if;
  if p_period_start_date <> date_trunc('month', p_period_start_date)::date
     or p_period_end_date <> (date_trunc('month', p_period_start_date) + interval '1 month - 1 day')::date
    then raise exception 'invalid_period_boundary'; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':p1-23-period:' || p_period_start_date::text, 0
  ));
  select event.calculation_id into prior_calculation_id
  from public.time_period_events event
  where event.organization_id = p_organization_id and event.operation_id = p_operation_id;
  if found then
    if not exists (select 1 from public.time_period_events event
      where event.organization_id = p_organization_id and event.operation_id = p_operation_id
        and event.request_hash = p_request_hash) then raise exception 'operation_id_conflict'; end if;
    return prior_calculation_id;
  end if;
  current_fingerprint := app_private.compute_p1_23_source_fingerprint(
    p_organization_id, p_period_start_date, p_period_end_date
  );
  if current_fingerprint <> p_source_fingerprint then raise exception 'stale_source_fingerprint'; end if;
  select count(*) into expected_employee_count
  from app_private.employee_records_employed_between(p_organization_id, p_period_start_date, p_period_end_date);
  select count(distinct value ->> 'employee_record_id') into supplied_employee_count
  from jsonb_array_elements(p_employee_results);
  if supplied_employee_count <> expected_employee_count
     or jsonb_array_length(p_employee_results) <> expected_employee_count then
    raise exception 'incomplete_period_population: expected %, supplied %, rows %',
      expected_employee_count, supplied_employee_count, jsonb_array_length(p_employee_results);
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_employee_results) value
    left join public.employee_records employee
      on employee.id = (value ->> 'employee_record_id')::uuid
      and employee.organization_id = p_organization_id
    where employee.id is null
  ) then raise exception 'invalid_employee_result_population'; end if;
  insert into public.time_periods(
    organization_id, period_start_date, period_end_date, prepared_by
  ) values (p_organization_id, p_period_start_date, p_period_end_date, p_actor_id)
  on conflict (organization_id, period_start_date, period_end_date) do nothing;
  select * into period_record from public.time_periods
  where organization_id = p_organization_id
    and period_start_date = p_period_start_date
    and period_end_date = p_period_end_date for update;
  if period_record.state = 'closed' then raise exception 'period_closed'; end if;
  select coalesce(max(version), 0) + 1 into calculation_version
  from public.time_period_calculations where period_id = period_record.id;
  insert into public.time_period_calculations(
    id, organization_id, period_id, version, source_fingerprint,
    target_minutes, source_seconds, credited_minutes, absence_minutes,
    overtime_minutes, account_event_minutes, generated_by
  ) select calculation_id, p_organization_id, period_record.id,
    calculation_version, p_source_fingerprint,
    coalesce(sum((value ->> 'target_minutes')::bigint), 0),
    coalesce(sum((value ->> 'source_seconds')::numeric), 0),
    coalesce(sum((value ->> 'credited_minutes')::bigint), 0),
    coalesce(sum((value ->> 'vacation_minutes')::bigint +
      (value ->> 'sickness_minutes')::bigint), 0),
    coalesce(sum((value ->> 'overtime_candidate_minutes')::bigint), 0),
    coalesce(sum((value ->> 'account_event_minutes')::bigint), 0), p_actor_id
  from jsonb_array_elements(p_employee_results);
  insert into public.time_period_employee_results(
    id, organization_id, calculation_id, employee_record_id, policy_version_id,
    previous_balance_minutes, target_minutes, source_seconds, source_minutes,
    credited_minutes, vacation_minutes, sickness_minutes, account_event_minutes,
    period_delta_minutes, overtime_candidate_minutes, closing_balance_minutes,
    authoritative_targets
  ) select (value ->> 'id')::uuid, p_organization_id, calculation_id,
    (value ->> 'employee_record_id')::uuid,
    nullif(value ->> 'policy_version_id', '')::uuid,
    (value ->> 'previous_balance_minutes')::integer,
    (value ->> 'target_minutes')::integer,
    (value ->> 'source_seconds')::numeric,
    (value ->> 'source_minutes')::integer,
    (value ->> 'credited_minutes')::integer,
    (value ->> 'vacation_minutes')::integer,
    (value ->> 'sickness_minutes')::integer,
    (value ->> 'account_event_minutes')::integer,
    (value ->> 'period_delta_minutes')::integer,
    (value ->> 'overtime_candidate_minutes')::integer,
    (value ->> 'closing_balance_minutes')::integer,
    (value ->> 'authoritative_targets')::boolean
  from jsonb_array_elements(p_employee_results);
  insert into public.time_period_daily_results(
    id, organization_id, employee_result_id, employee_record_id, local_date,
    activity_kind, travel_route, travel_role, standby_context, credit_percentage,
    source_seconds, source_minutes, credited_seconds, credited_minutes,
    rounding_delta_seconds, target_minutes, vacation_minutes, sickness_minutes,
    night_minutes, sunday_minutes, public_holiday_minutes
  ) select (value ->> 'id')::uuid, p_organization_id,
    (value ->> 'employee_result_id')::uuid,
    (value ->> 'employee_record_id')::uuid,
    (value ->> 'local_date')::date,
    (value ->> 'activity_kind')::public.time_segment_kind,
    nullif(value ->> 'travel_route', '')::public.time_travel_route,
    nullif(value ->> 'travel_role', '')::public.time_travel_role,
    nullif(value ->> 'standby_context', '')::public.time_standby_context,
    (value ->> 'credit_percentage')::smallint,
    (value ->> 'source_seconds')::numeric,
    (value ->> 'source_minutes')::integer,
    (value ->> 'credited_seconds')::numeric,
    (value ->> 'credited_minutes')::integer,
    (value ->> 'rounding_delta_seconds')::numeric,
    coalesce((value ->> 'target_minutes')::integer, 0),
    coalesce((value ->> 'vacation_minutes')::integer, 0),
    coalesce((value ->> 'sickness_minutes')::integer, 0),
    coalesce((value ->> 'night_minutes')::integer, 0),
    coalesce((value ->> 'sunday_minutes')::integer, 0),
    coalesce((value ->> 'public_holiday_minutes')::integer, 0)
  from jsonb_array_elements(p_daily_results);
  insert into public.time_period_result_sources(
    organization_id, employee_result_id, daily_result_id, source_kind,
    source_id, source_key, source_fingerprint, source_snapshot
  ) select p_organization_id, (value ->> 'employee_result_id')::uuid,
    nullif(value ->> 'daily_result_id', '')::uuid, value ->> 'source_kind',
    nullif(value ->> 'source_id', '')::uuid, nullif(value ->> 'source_key', ''),
    value ->> 'source_fingerprint', coalesce(value -> 'source_snapshot', '{}'::jsonb)
  from jsonb_array_elements(p_sources);
  insert into public.time_period_findings(
    organization_id, calculation_id, employee_record_id, local_date,
    finding_kind, severity, source_fingerprint, explanation
  ) select p_organization_id, calculation_id,
    nullif(value ->> 'employee_record_id', '')::uuid,
    nullif(value ->> 'local_date', '')::date,
    (value ->> 'finding_kind')::public.time_period_finding_kind,
    (value ->> 'severity')::public.time_finding_severity,
    value ->> 'source_fingerprint', coalesce(value -> 'explanation', '{}'::jsonb)
  from jsonb_array_elements(p_findings);
  update public.time_periods set
    current_calculation_id = calculation_id,
    state = case when state = 'reopened' then 'reopened'::public.time_period_state
      else 'prepared'::public.time_period_state end,
    version = version + 1, updated_at = now()
  where id = period_record.id;
  insert into public.time_period_events(
    organization_id, period_id, event_type, calculation_id, operation_id,
    request_hash, actor_id, event_payload
  ) values (
    p_organization_id, period_record.id,
    case when calculation_version = 1 then 'prepared' else 'recalculated' end,
    calculation_id, p_operation_id, p_request_hash, p_actor_id,
    jsonb_build_object('calculation_version', calculation_version,
      'source_fingerprint', p_source_fingerprint)
  );
  return calculation_id;
end;
$$;

create or replace function public.prepare_time_period(
  p_actor_id uuid,
  p_organization_id uuid,
  p_period_start_date date,
  p_period_end_date date,
  p_source_fingerprint text,
  p_employee_results jsonb,
  p_daily_results jsonb,
  p_sources jsonb,
  p_findings jsonb,
  p_operation_id uuid,
  p_request_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not app_private.is_p1_23_org_manager(p_organization_id, p_actor_id) then
    raise exception 'forbidden';
  end if;
  if jsonb_typeof(p_employee_results) is distinct from 'array'
     or jsonb_typeof(p_daily_results) is distinct from 'array'
     or jsonb_typeof(p_sources) is distinct from 'array'
     or jsonb_typeof(p_findings) is distinct from 'array' then
    raise exception 'invalid_period_payload';
  end if;
  if exists (
    select employed.employee_record_id
    from app_private.employee_records_employed_between(
      p_organization_id, p_period_start_date, p_period_end_date
    ) employed
    except
    select (value->>'employee_record_id')::uuid
    from jsonb_array_elements(p_employee_results)
  ) or exists (
    select (value->>'employee_record_id')::uuid
    from jsonb_array_elements(p_employee_results)
    except
    select employed.employee_record_id
    from app_private.employee_records_employed_between(
      p_organization_id, p_period_start_date, p_period_end_date
    ) employed
  ) then
    raise exception 'incomplete_period_population';
  end if;
  -- The app says how many earlier employments its targets counted, and the count is
  -- stored nowhere. A release from before this table sends none: it would give the days
  -- of an earlier employment no target and no absence, so such a month is refused.
  if exists (
    select 1 from jsonb_array_elements(p_employee_results) result
    where coalesce((result.value ->> 'earlier_employments')::integer, 0) is distinct from (
      select count(*) from public.employee_earlier_employments earlier
      where earlier.organization_id = p_organization_id
        and earlier.employee_record_id = (result.value ->> 'employee_record_id')::uuid
        and coalesce(earlier.first_day, p_period_start_date) <= p_period_end_date
        and earlier.last_day >= p_period_start_date
    )
  ) then
    raise exception 'incomplete_period_population';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_daily_results) daily
    where not exists (
      select 1 from jsonb_array_elements(p_employee_results) result
      where result->>'id' = daily->>'employee_result_id'
    )
  ) or exists (
    select 1 from jsonb_array_elements(p_sources) source
    where not exists (
      select 1 from jsonb_array_elements(p_employee_results) result
      where result->>'id' = source->>'employee_result_id'
    )
  ) then
    raise exception 'invalid_result_payload_parent';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_organization_id::text || ':p1-23-period:' || p_period_start_date::text, 0
  ));
  return public.prepare_time_period_p1_23_base(
    p_actor_id, p_organization_id, p_period_start_date, p_period_end_date,
    p_source_fingerprint, p_employee_results, p_daily_results, p_sources,
    p_findings, p_operation_id, p_request_hash
  );
end;
$$;

create or replace function app_private.compute_p1_23_source_fingerprint(
  p_organization_id uuid,
  p_period_start_date date,
  p_period_end_date date
)
returns text language sql stable security definer set search_path = '' as $$
  select encode(extensions.digest((jsonb_build_object(
    'period_sources', app_private.compute_p1_23_source_fingerprint_base(
      p_organization_id,
      p_period_start_date,
      p_period_end_date
    ),
    'holiday_settings', coalesce((
      select jsonb_build_object(
        'holiday_region', settings.holiday_region,
        'holiday_region_history', settings.holiday_region_history
      )
      from public.organization_settings settings
      where settings.organization_id = p_organization_id
    ), '{}'::jsonb),
    'closure_days', coalesce((
      select jsonb_agg(to_jsonb(closure_day) order by closure_day.closure_date, closure_day.id)
      from public.organization_closure_days closure_day
      where closure_day.organization_id = p_organization_id
        and closure_day.closure_date between p_period_start_date and p_period_end_date
    ), '[]'::jsonb)
  ) || coalesce((
    select jsonb_build_object(
      'school_days',
      jsonb_agg(jsonb_build_array(school.employee_record_id, school.school_date)
        order by school.employee_record_id, school.school_date)
    )
    from (
      select distinct school_day.employee_record_id, day::date as school_date
      from public.school_days school_day
      cross join lateral generate_series(
        greatest(school_day.start_date, p_period_start_date)::timestamp,
        least(coalesce(school_day.end_date, p_period_end_date), p_period_end_date)::timestamp,
        interval '1 day'
      ) day
      where school_day.organization_id = p_organization_id
        and school_day.cancelled_at is null
        and school_day.start_date <= p_period_end_date
        and coalesce(school_day.end_date, p_period_end_date) >= p_period_start_date
        and (school_day.kind = 'block' or extract(isodow from day)::integer - 1 = school_day.weekday)
    ) school
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object(
      'standby_rules',
      jsonb_agg(jsonb_build_array(rule.id, rule.effective_from, rule.counts_as_working_time)
        order by rule.effective_from, rule.recorded_at, rule.id)
    )
    from public.standby_working_time_rules rule
    where rule.organization_id = p_organization_id
      and not rule.carried_over
      and rule.effective_from <= p_period_end_date
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('outside_corrections', jsonb_agg(application.id order by application.id))
    from public.time_correction_applications application
    where application.organization_id = p_organization_id
      and app_private.time_correction_touches_days(
        application.before_snapshot, application.applied_snapshot, p_period_start_date - 1, p_period_end_date
      )
      -- The base holds every correction with an applied time in the month.
      and not exists (
        select 1 from jsonb_array_elements(coalesce(application.applied_snapshot -> 'facts', '[]'::jsonb)) fact
        where (nullif(fact.value ->> 'timestamp', '')::timestamptz at time zone 'Europe/Berlin')::date
          between p_period_start_date and p_period_end_date
      )
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('last_midnight_ends', jsonb_agg(to_jsonb(entry) order by entry.id))
    from public.time_entries entry
    where entry.organization_id = p_organization_id
      and entry.entry_type in ('clock_out', 'break_end')
      and entry.timestamp = ((p_period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('older_break_ends', jsonb_agg(entry.id order by entry.id))
    from public.time_entries entry
    where entry.organization_id = p_organization_id
      and entry.entry_type = 'break_end'
      and entry.status = 'approved'
      and entry.timestamp >= ((p_period_start_date - 1)::timestamp at time zone 'Europe/Berlin')
      and entry.timestamp < ((p_period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
    having count(*) > 0
  ), '{}'::jsonb) || coalesce((
    select jsonb_build_object('earlier_employments', jsonb_agg(
      jsonb_build_array(earlier.employee_record_id, earlier.first_day, earlier.last_day)
      order by earlier.employee_record_id, earlier.last_day))
    from public.employee_earlier_employments earlier
    where earlier.organization_id = p_organization_id
      and coalesce(earlier.first_day, p_period_start_date) <= p_period_end_date
      and earlier.last_day >= p_period_start_date
    having count(*) > 0
  ), '{}'::jsonb))::text, 'sha256'), 'hex');
$$;
