-- A closed month keeps its numbers when a person's Wochenplan or entry or exit
-- date changes for its days. The app names those days as it names a changed
-- absence, so it reads what changed since the month's preparation from here.

-- The card reads the personnel history of the last weeks, not all of it.
create index employee_record_events_org_created_at_idx
  on public.employee_record_events (organization_id, created_at);

-- A history entry's date; null when it holds none or none that can be read.
create function app_private.date_or_null(p_text text)
returns date language sql stable set search_path = '' as $$
  select case when pg_input_is_valid(p_text, 'date') then p_text::date end
$$;
revoke all on function app_private.date_or_null(text) from public, anon, authenticated, service_role;
grant execute on function app_private.date_or_null(text) to service_role;

-- The changes a closed month was closed without: one row per change and closed
-- month it can touch, with its cause and its days. An absence keeps its history
-- payload. A Wochenplan and an employment date give their days in the same form:
-- start_date to end_date, open when null, or both sides of a correction. An open
-- start is the first day of the calendar.
create function public.read_changes_after_close(p_organization_id uuid, p_first_date date, p_last_date date)
returns table (period_start_date date, employee_record_id uuid, cause text, change jsonb)
language sql stable security invoker set search_path = '' as $$
  with closed as (
    -- As in read_absence_changes_after_close: a close refuses once one of these
    -- sources changed after its preparation, so the preparation is the line.
    select period.period_start_date, period.period_end_date, calculation.generated_at as changed_from
    from public.time_periods period
    join public.time_period_close_versions close
      on close.id = period.current_close_version_id and close.organization_id = period.organization_id
    join public.time_period_calculations calculation
      on calculation.id = close.calculation_id and calculation.organization_id = close.organization_id
    where period.organization_id = p_organization_id
      and period.state = 'closed'
      and period.period_start_date <= p_last_date
      and period.period_end_date >= p_first_date
  ), events as (
    select event.id, event.employee_record_id, event.created_at, event.event_type, event.event_payload as payload
    from public.employee_record_events event
    where event.organization_id = p_organization_id
      and event.created_at >= (select min(closed.changed_from) from closed)
      and event.event_type in (
        'schedule_added', 'schedule_updated', 'schedule_deleted',
        'created', 'master_data_updated', 'employment_transition', 'membership_removed'
      )
  ), changes as (
    -- A Wochenplan counts from its start until the next other one. Its seven
    -- weekday targets are the portion, so a correction that keeps them changes
    -- only the days it adds or removes.
    select event.employee_record_id, event.created_at, 'schedule' as cause,
      min(coalesce(version.first_day, '-infinity')) as first_day,
      max(coalesce(version.last_day, 'infinity')) as last_day,
      jsonb_object_agg(version.side, jsonb_build_object(
        'start_date', coalesce(version.first_day, '0001-01-01'),
        'end_date', version.last_day,
        'day_portion', version.day_minutes
      )) as change
    from events event
    cross join lateral (
      select plan.side, plan.first_day, plan.day_minutes, (
        select min(other.valid_from) - 1
        from public.work_schedules other
        where other.organization_id = p_organization_id
          and other.employee_record_id = event.employee_record_id
          and other.id::text is distinct from event.payload ->> 'schedule_id'
          and other.valid_from > plan.first_day
      ) as last_day
      from (
        select side.name as side, app_private.date_or_null(side.version ->> 'valid_from') as first_day,
          (side.version -> 'day_minutes')::text as day_minutes
        from (values
          ('before', event.payload -> 'before'),
          ('after', event.payload -> 'after'),
          ('only', case when event.event_type <> 'schedule_updated'
            then coalesce(event.payload -> 'deleted', event.payload) end)
        ) side(name, version)
        where side.version is not null
      ) plan
    ) version
    where event.event_type in ('schedule_added', 'schedule_updated', 'schedule_deleted')
    group by event.id, event.employee_record_id, event.created_at
    union all
    select event.employee_record_id, event.created_at, 'employment',
      coalesce(days.first_day, '-infinity'), coalesce(days.last_day, 'infinity'),
      jsonb_build_object('start_date', coalesce(days.first_day, '0001-01-01'), 'end_date', days.last_day)
    from events event
    join public.employee_records record
      on record.organization_id = p_organization_id and record.id = event.employee_record_id
    cross join lateral (
      select event.payload ->> 'transitionKind' as step,
        app_private.date_or_null(event.payload ->> 'effectiveOn') as effective_on,
        app_private.date_or_null(event.payload ->> 'entry_date') as entry_date,
        app_private.date_or_null(event.payload ->> 'exit_date') as exit_date,
        app_private.date_or_null(event.payload #>> '{changes,entry_date,from}') as old_entry,
        app_private.date_or_null(event.payload #>> '{changes,entry_date,to}') as new_entry,
        app_private.date_or_null(event.payload #>> '{changes,exit_date,from}') as old_exit,
        app_private.date_or_null(event.payload #>> '{changes,exit_date,to}') as new_exit
    ) value
    cross join lateral (
      -- A new record's entry date may be filled in later. That change covers only the
      -- days before the date, so the record's own date gives the days from it on.
      -- Without any entry date the record would name every closed month.
      select coalesce(value.entry_date, record.entry_date) as first_day, null::date as last_day
      where event.event_type = 'created' and coalesce(value.entry_date, record.entry_date) is not null
      union all
      -- A person who comes back: the months before the step were right without
      -- them, so only the days from it on count. A start also replaces the entry
      -- date. A reactivation keeps the old one, so today's dates count the days
      -- since the exit too; naming them would ask for a month of minus hours.
      select value.effective_on, null
      where event.event_type = 'employment_transition' and value.step in ('start', 'reactivate')
      union all
      -- The exit date is the last day of employment.
      select value.effective_on + 1, null
      where event.event_type = 'employment_transition' and value.step = 'exit'
      union all
      select value.exit_date + 1, null where event.event_type = 'membership_removed'
      union all
      -- A mistaken exit or a plan is taken back. The entry does not say which dates
      -- return, but no day before the record's entry date changes.
      select record.entry_date, null
      where event.event_type = 'employment_transition' and value.step in ('reverse', 'cancel_scheduled')
      union all
      -- The days between the old and the new date; without one of them, all days up to the other.
      select case when value.old_entry is not null and value.new_entry is not null
          then least(value.old_entry, value.new_entry) end,
        greatest(value.old_entry, value.new_entry) - 1
      where event.payload -> 'changes' ? 'entry_date'
      union all
      select least(value.old_exit, value.new_exit) + 1,
        case when value.old_exit is not null and value.new_exit is not null
          then greatest(value.old_exit, value.new_exit) end
      where event.payload -> 'changes' ? 'exit_date'
    ) days
  )
  select absence.period_start_date, absence.employee_record_id, 'absence', absence.event_payload
  from public.read_absence_changes_after_close(p_organization_id, p_first_date, p_last_date) absence
  union all
  select closed.period_start_date, changes.employee_record_id, changes.cause,
    coalesce(changes.change -> 'only', changes.change)
  from changes
  join closed
    on changes.created_at >= closed.changed_from
    and changes.first_day <= closed.period_end_date
    and changes.last_day >= closed.period_start_date
  order by 1, 2, 3, 4
$$;
revoke all on function public.read_changes_after_close(uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.read_changes_after_close(uuid, date, date) to service_role;

-- What closed months stored for these people: one row per month and person, with
-- the target, vacation and sickness minutes of each day in the order of the days.
create function public.read_closed_month_days(
  p_organization_id uuid, p_employee_record_ids uuid[], p_first_date date, p_last_date date
)
returns table (
  period_start_date date, employee_record_id uuid,
  days date[], target_minutes integer[], vacation_minutes integer[], sickness_minutes integer[]
)
language sql stable security invoker set search_path = '' as $$
  select day.period_start_date, day.employee_record_id,
    array_agg(day.local_date order by day.local_date),
    array_agg(day.target order by day.local_date),
    array_agg(day.vacation order by day.local_date),
    array_agg(day.sickness order by day.local_date)
  from (
    select period.period_start_date, result.employee_record_id, daily.local_date,
      sum(daily.target_minutes)::integer as target,
      sum(daily.vacation_minutes)::integer as vacation,
      sum(daily.sickness_minutes)::integer as sickness
    from public.time_periods period
    join public.time_period_close_versions close
      on close.id = period.current_close_version_id and close.organization_id = period.organization_id
    join public.time_period_employee_results result
      on result.calculation_id = close.calculation_id and result.organization_id = close.organization_id
    join public.time_period_daily_results daily
      on daily.employee_result_id = result.id and daily.organization_id = result.organization_id
    where period.organization_id = p_organization_id
      and period.state = 'closed'
      and period.period_start_date <= p_last_date
      and period.period_end_date >= p_first_date
      and result.employee_record_id = any (p_employee_record_ids)
    group by period.period_start_date, result.employee_record_id, daily.local_date
  ) day
  group by day.period_start_date, day.employee_record_id
  order by day.period_start_date, day.employee_record_id
$$;
revoke all on function public.read_closed_month_days(uuid, uuid[], date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.read_closed_month_days(uuid, uuid[], date, date) to service_role;
