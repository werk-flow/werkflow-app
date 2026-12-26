-- An exit recorded over an earlier exit date (werk-flow/werkflow-planning#1249).
--
-- A closed month names the days whose employment changed after its close. An exit step
-- named only the days after its own date. With 15 June on the record and 24 June
-- recorded later, 16 to 24 June count again, and a closed June did not say so. A
-- planned exit named nothing at all.
--
-- Since 20271222120037_keep_earlier_employments.sql a step's history entry holds the
-- exit date it replaced, so both now count from the day after the earlier of the two
-- dates. An entry without a replaced date keeps its days.
--
-- Expand only: the function keeps its signature, result and grants. The rest of it is
-- 20271222120026_read_changes_after_a_close.sql.
--
-- Prevention: Tier 2 supabase/tests/closed_month_changes.sql.

create or replace function public.read_changes_after_close(p_organization_id uuid, p_first_date date, p_last_date date)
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
    select event.employee_record_id, event.created_at, event.event_type, event.event_payload as payload
    from public.employee_record_events event
    where event.organization_id = p_organization_id
      and event.created_at >= (select min(closed.changed_from) from closed)
      and event.event_type in (
        'schedule_added', 'schedule_updated', 'schedule_deleted',
        'created', 'master_data_updated', 'employment_transition', 'membership_removed'
      )
  ), changes as (
    -- A Wochenplan keeps its history entry: the app rebuilds from it which plans
    -- the month was prepared with. It can touch every month from its start on.
    select event.employee_record_id, event.created_at, 'schedule' as cause,
      (
        select min(coalesce(app_private.date_or_null(version ->> 'valid_from'), '-infinity'))
        from unnest(case event.event_type
          when 'schedule_updated' then array[event.payload -> 'before', event.payload -> 'after']
          when 'schedule_deleted' then array[event.payload -> 'deleted']
          else array[event.payload]
        end) version
      ) as first_day,
      'infinity'::date as last_day,
      event.payload as change
    from events event
    where event.event_type in ('schedule_added', 'schedule_updated', 'schedule_deleted')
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
        app_private.date_or_null(event.payload ->> 'replacedExitDate') as replaced_exit,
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
      -- The exit date is the last day of employment. Over an earlier exit date the days
      -- after that one change too, also when the new exit is only planned.
      select least(value.effective_on, value.replaced_exit) + 1, null
      where event.event_type = 'employment_transition' and value.step in ('exit', 'plan_exit')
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
  select late.period_start_date, late.employee_record_id, late.cause, late.change
  from (
    select absence.period_start_date, absence.employee_record_id, 'absence' as cause,
      absence.event_payload as change, null::timestamptz as created_at
    from public.read_absence_changes_after_close(p_organization_id, p_first_date, p_last_date) absence
    union all
    select closed.period_start_date, changes.employee_record_id, changes.cause, changes.change, changes.created_at
    from changes
    join closed
      on changes.created_at >= closed.changed_from
      and changes.first_day <= closed.period_end_date
      and changes.last_day >= closed.period_start_date
  ) late
  order by late.period_start_date, late.employee_record_id, late.cause, late.created_at, late.change
$$;
